/**
 * Iterative, bounded-concurrency filesystem scanner built on fs.opendir + lstat(bigint).
 *
 * Safety guarantees:
 * - Includes ALL hidden files/dotfiles and special files without opening them.
 * - Uses BigInt `${dev}:${ino}` keys so 64-bit inodes never collide.
 * - Tracks ancestor directory keys via parent links (O(depth), zero allocation) to stop
 *   symlink cycles AND Linux bind-mount / macOS APFS firmlink loops.
 * - Uses a global seen-directory set when following symlinks to defeat diamond blowups.
 * - Deduplicates hard links (nlink > 1) so allocated disk usage is accurate.
 * - Supports live progressive UI updates, AbortSignal cancellation, and subtree rescan.
 */

import type { BigIntStats, Dir } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  OPENDIR_BUFFER_SIZE,
  POSIX_BLOCK_BYTES,
  PROGRESS_THROTTLE_MS,
} from '../constants.js';
import { HardlinkRegistry, rededupTreeHardlinks } from '../model/hardlink.js';
import { createNode, getNodePath, hasFlag, setFlag } from '../model/node.js';
import { rollupTreeSizes } from '../model/size.js';
import {
  EntryFlags,
  type EntryNode,
  type ScanOptions,
  type ScanProgress,
} from '../model/types.js';
import { getErrorCode } from './errors.js';
import { safeReadlink } from './symlink.js';

interface DirTask {
  node: EntryNode;
  dirPath: string;
  depth: number;
}

export type ProgressCallback = (progress: ScanProgress) => void;

export interface ScanResult {
  root: EntryNode;
  progress: ScanProgress;
}

/** Builds an exact collision-free key from BigInt device and inode numbers. */
function makeDevInoKey(stat: BigIntStats): string {
  return `${stat.dev}:${stat.ino}`;
}

/**
 * Checks whether `key` appears anywhere above `node` in the current branch.
 * Walking parent pointers avoids copying ancestor Sets per queued directory.
 */
function hasAncestorKey(node: EntryNode, key: string): boolean {
  let cursor: EntryNode | null = node.parent;
  while (cursor !== null) {
    if (cursor.devInoKey === key) return true;
    cursor = cursor.parent;
  }
  return false;
}

/** Converts BigInt POSIX stat sizes safely into JS numbers. */
function extractSizes(stat: BigIntStats): { ownDiskBytes: number; ownApparentBytes: number } {
  const blocks = stat.blocks >= 0n ? stat.blocks : 0n;
  const size = stat.size >= 0n ? stat.size : 0n;
  return {
    ownDiskBytes: Number(blocks * POSIX_BLOCK_BYTES),
    ownApparentBytes: Number(size),
  };
}

/** Updates ancestor directory totals incrementally so progressive TUI renders stay live. */
function propagateDelta(
  startParent: EntryNode | null,
  diskDelta: number,
  apparentDelta: number,
  fileDelta: number,
  dirDelta: number,
  symlinkDelta: number,
  errorDelta: number,
): void {
  let cursor: EntryNode | null = startParent;
  while (cursor !== null) {
    cursor.diskBytes += diskDelta;
    cursor.apparentBytes += apparentDelta;
    cursor.fileCount += fileDelta;
    cursor.dirCount += dirDelta;
    cursor.symlinkCount += symlinkDelta;
    cursor.errorCount += errorDelta;
    cursor.sortDirty = true;
    cursor = cursor.parent;
  }
}

/** Creates initial error flags/code for a failed lstat on a directory entry. */
function makeErrorNode(parent: EntryNode, name: string, err: unknown): EntryNode {
  const flags = EntryFlags.HasError | (name.startsWith('.') ? EntryFlags.IsHidden : 0);
  return createNode({
    name,
    parent,
    flags,
    errorCode: getErrorCode(err),
  });
}

/** Core async queue runner shared by full scans and subtree rescans. */
async function runScan(
  rootNode: EntryNode,
  rootPath: string,
  rootDev: bigint | null,
  options: ScanOptions,
  signal: AbortSignal | undefined,
  onProgress: ProgressCallback | undefined,
): Promise<ScanProgress> {
  const startedAt = Date.now();
  let lastEmitAt = 0;

  const hardlinks = new HardlinkRegistry();
  const seenDirs = new Set<string>();
  if (rootNode.devInoKey !== undefined) {
    seenDirs.add(rootNode.devInoKey);
  }

  const queue: DirTask[] = [{ node: rootNode, dirPath: rootPath, depth: 0 }];
  let queueHead = 0;
  let activeWorkers = 0;

  let scannedEntries = 0;
  let scannedDirs = 0;
  let totalDiskBytes = rootNode.ownDiskBytes;
  let totalApparentBytes = rootNode.ownApparentBytes;
  let errorCount = hasFlag(rootNode, EntryFlags.HasError) ? 1 : 0;
  let currentPath = rootPath;

  const waiters: Array<() => void> = [];
  const notifyWaiters = (): void => {
    while (waiters.length > 0) {
      const resolve = waiters.pop();
      resolve?.();
    }
  };

  const buildProgress = (done: boolean): ScanProgress => ({
    scannedEntries,
    scannedDirs,
    totalDiskBytes,
    totalApparentBytes,
    errorCount,
    currentPath,
    elapsedMs: Date.now() - startedAt,
    cancelled: signal?.aborted === true,
    done,
  });

  const maybeEmitProgress = (force = false): void => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < PROGRESS_THROTTLE_MS) return;
    lastEmitAt = now;
    onProgress(buildProgress(false));
  };

  const enqueueDir = (task: DirTask): void => {
    queue.push(task);
    notifyWaiters();
  };

  const processEntry = async (
    task: DirTask,
    name: string,
    children: EntryNode[],
  ): Promise<void> => {
    const fullPath = path.join(task.dirPath, name);
    currentPath = fullPath;
    scannedEntries++;

    let stat: BigIntStats;
    try {
      stat = await fs.lstat(fullPath, { bigint: true });
    } catch (err) {
      const errNode = makeErrorNode(task.node, name, err);
      children.push(errNode);
      errorCount++;
      propagateDelta(task.node, 0, 0, 1, 0, 0, 1);
      maybeEmitProgress();
      return;
    }

    const isHiddenEntry = name.startsWith('.');
    const { ownDiskBytes, ownApparentBytes } = extractSizes(stat);
    const mtimeMs = Number(stat.mtimeMs);
    const mode = Number(stat.mode);

    let flags = EntryFlags.None;
    if (isHiddenEntry) flags |= EntryFlags.IsHidden;

    if (stat.isSymbolicLink()) {
      flags |= EntryFlags.IsSymlink;
      const link = await safeReadlink(fullPath);
      let linkTarget = link.target;
      let errorCode = link.errorCode;

      if (errorCode !== undefined) {
        flags |= EntryFlags.HasError;
        errorCount++;
      }

      let targetStat: BigIntStats | null = null;
      if (linkTarget !== undefined) {
        try {
          targetStat = await fs.stat(fullPath, { bigint: true });
        } catch (err) {
          const probeCode = getErrorCode(err);
          flags |= EntryFlags.IsBrokenLink;
          if (probeCode === 'ELOOP') {
            flags |= EntryFlags.IsCycle | EntryFlags.HasError;
            errorCode = 'ELOOP';
            errorCount++;
          } else {
            errorCode = probeCode;
          }
        }
      }

      const followTargetDir =
        options.followSymlinks &&
        targetStat !== null &&
        targetStat.isDirectory() &&
        task.depth < options.maxDepth;

      let devInoKey: string | undefined;
      let isFollowable = false;

      if (followTargetDir && targetStat !== null) {
        const key = makeDevInoKey(targetStat);
        devInoKey = key;

        if (hasAncestorKey(task.node, key) || task.node.devInoKey === key) {
          flags |= EntryFlags.IsCycle;
        } else if (seenDirs.has(key)) {
          flags |= EntryFlags.IsDupRef;
        } else if (!options.crossFs && rootDev !== null && targetStat.dev !== rootDev) {
          flags |= EntryFlags.IsMountPoint;
        } else {
          seenDirs.add(key);
          flags |= EntryFlags.IsDir;
          isFollowable = true;
        }
      }

      const node = createNode({
        name,
        parent: task.node,
        flags,
        ownDiskBytes,
        ownApparentBytes,
        mtimeMs,
        mode,
        ...(linkTarget !== undefined ? { linkTarget } : {}),
        ...(errorCode !== undefined ? { errorCode } : {}),
        ...(devInoKey !== undefined ? { devInoKey } : {}),
      });
      if (isFollowable) {
        node.children = [];
        setFlag(node, EntryFlags.IsScanning, true);
        enqueueDir({ node, dirPath: fullPath, depth: task.depth + 1 });
      }

      children.push(node);
      totalDiskBytes += ownDiskBytes;
      totalApparentBytes += ownApparentBytes;
      propagateDelta(
        task.node,
        ownDiskBytes,
        ownApparentBytes,
        0,
        0,
        1,
        hasFlag(node, EntryFlags.HasError) ? 1 : 0,
      );
      maybeEmitProgress();
      return;
    }

    if (stat.isDirectory()) {
      const key = makeDevInoKey(stat);
      flags |= EntryFlags.IsDir;

      const isDifferentFs = rootDev !== null && stat.dev !== rootDev;
      const isAncestorLoop = hasAncestorKey(task.node, key) || task.node.devInoKey === key;
      const isDupDir = options.followSymlinks && seenDirs.has(key);

      if (isDifferentFs) flags |= EntryFlags.IsMountPoint;
      if (isAncestorLoop) flags |= EntryFlags.IsCycle;
      else if (isDupDir) flags |= EntryFlags.IsDupRef;

      const node = createNode({
        name,
        parent: task.node,
        flags,
        ownDiskBytes,
        ownApparentBytes,
        mtimeMs,
        mode,
        devInoKey: key,
      });

      const canDescend =
        !isAncestorLoop &&
        !isDupDir &&
        task.depth < options.maxDepth &&
        (options.crossFs || !isDifferentFs);

      if (canDescend) {
        seenDirs.add(key);
        node.children = [];
        setFlag(node, EntryFlags.IsScanning, true);
        enqueueDir({ node, dirPath: fullPath, depth: task.depth + 1 });
      }

      children.push(node);
      totalDiskBytes += ownDiskBytes;
      totalApparentBytes += ownApparentBytes;
      propagateDelta(task.node, ownDiskBytes, ownApparentBytes, 0, 1, 0, 0);
      maybeEmitProgress();
      return;
    }

    // Regular file or special file (FIFO, socket, block/char device)
    const isRegular = stat.isFile();
    if (!isRegular) {
      flags |= EntryFlags.IsSpecial;
    }

    let devInoKey: string | undefined;
    let nlink: number | undefined;
    let countedDiskBytes = ownDiskBytes;

    if (isRegular && stat.nlink > 1n) {
      flags |= EntryFlags.IsHardlink;
      devInoKey = makeDevInoKey(stat);
      nlink = Number(stat.nlink);
      if (hardlinks.markAndCheckDuplicate(devInoKey)) {
        flags |= EntryFlags.IsDeduped;
        countedDiskBytes = 0;
      }
    }

    const node = createNode({
      name,
      parent: task.node,
      flags,
      ownDiskBytes,
      ownApparentBytes,
      mtimeMs,
      mode,
      ...(devInoKey !== undefined ? { devInoKey } : {}),
      ...(nlink !== undefined ? { nlink } : {}),
    });

    children.push(node);
    totalDiskBytes += countedDiskBytes;
    totalApparentBytes += ownApparentBytes;
    propagateDelta(task.node, countedDiskBytes, ownApparentBytes, 1, 0, 0, 0);
    maybeEmitProgress();
  };

  const processDirectory = async (task: DirTask): Promise<void> => {
    scannedDirs++;
    const children: EntryNode[] = [];
    task.node.children = children;

    let dirHandle: Dir | undefined;
    try {
      dirHandle = await fs.opendir(task.dirPath, { bufferSize: OPENDIR_BUFFER_SIZE });
      for await (const dirent of dirHandle) {
        if (signal?.aborted) break;
        await processEntry(task, dirent.name, children);
      }
    } catch (err) {
      setFlag(task.node, EntryFlags.HasError, true);
      task.node.errorCode = getErrorCode(err);
      errorCount++;
      propagateDelta(task.node, 0, 0, 0, 0, 0, 1);
    } finally {
      setFlag(task.node, EntryFlags.IsScanning, false);
      task.node.sortDirty = true;
      if (dirHandle !== undefined) {
        try {
          await dirHandle.close();
        } catch (closeErr) {
          // Handle may already be closed when loop finishes normally.
          const code = getErrorCode(closeErr);
          if (code !== 'ERR_DIR_CLOSED') {
            setFlag(task.node, EntryFlags.HasError, true);
            task.node.errorCode ??= code;
          }
        }
      }
    }
  };

  const workerCount = Math.max(1, options.concurrency);
  const runWorker = async (): Promise<void> => {
    while (true) {
      if (signal?.aborted) return;

      if (queueHead < queue.length) {
        const task = queue[queueHead];
        queueHead++;
        // Periodically compact consumed prefix so huge queues don't retain references.
        if (queueHead > 1024 && queueHead * 2 >= queue.length) {
          queue.splice(0, queueHead);
          queueHead = 0;
        }
        if (!task) continue;

        activeWorkers++;
        try {
          await processDirectory(task);
        } finally {
          activeWorkers--;
          if (queueHead >= queue.length && activeWorkers === 0) {
            notifyWaiters();
          }
        }
        continue;
      }

      if (activeWorkers === 0) return;

      await new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    }
  };

  const workers = Array.from({ length: workerCount }, () => runWorker());
  await Promise.all(workers);

  maybeEmitProgress(true);
  return buildProgress(true);
}

/**
 * Scans `options.rootPath` into a compact EntryNode tree with accurate disk usage
 * and apparent size rollups.
 */
export async function scanDirectory(
  options: ScanOptions,
  signal?: AbortSignal,
  onProgress?: ProgressCallback,
): Promise<ScanResult> {
  const rootPath = path.resolve(options.rootPath);
  const stat = await fs.stat(rootPath, { bigint: true });

  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${rootPath}`);
  }

  const { ownDiskBytes, ownApparentBytes } = extractSizes(stat);
  const rootName = path.basename(rootPath) || rootPath;
  const rootNode = createNode({
    name: rootName,
    parent: null,
    flags: EntryFlags.IsDir | EntryFlags.IsExpanded | (rootName.startsWith('.') ? EntryFlags.IsHidden : 0),
    ownDiskBytes,
    ownApparentBytes,
    mtimeMs: Number(stat.mtimeMs),
    mode: Number(stat.mode),
    devInoKey: makeDevInoKey(stat),
  });
  rootNode.children = [];

  const progress = await runScan(rootNode, rootPath, stat.dev, options, signal, onProgress);
  rollupTreeSizes(rootNode);

  return {
    root: rootNode,
    progress: {
      ...progress,
      totalDiskBytes: rootNode.diskBytes,
      totalApparentBytes: rootNode.apparentBytes,
      errorCount: rootNode.errorCount,
    },
  };
}

/**
 * Re-scans a single directory subtree in place and re-runs hardlink deduplication
 * plus bottom-up size rollup on `root` so totals shared with sibling folders stay exact.
 */
export async function rescanSubtree(
  root: EntryNode,
  rootPath: string,
  target: EntryNode,
  options: ScanOptions,
  signal?: AbortSignal,
  onProgress?: ProgressCallback,
): Promise<ScanProgress> {
  const targetPath = getNodePath(target, rootPath);
  let targetDev: bigint | null = null;

  try {
    const stat = await fs.lstat(targetPath, { bigint: true });
    targetDev = stat.dev;
    const { ownDiskBytes, ownApparentBytes } = extractSizes(stat);
    target.ownDiskBytes = ownDiskBytes;
    target.ownApparentBytes = ownApparentBytes;
    target.mtimeMs = Number(stat.mtimeMs);
    target.mode = Number(stat.mode);
    target.devInoKey = makeDevInoKey(stat);
    setFlag(target, EntryFlags.HasError, false);
    delete target.errorCode;
  } catch (err) {
    setFlag(target, EntryFlags.HasError, true);
    target.errorCode = getErrorCode(err);
    target.children = [];
    rededupTreeHardlinks(root);
    rollupTreeSizes(root);
    return {
      scannedEntries: 0,
      scannedDirs: 0,
      totalDiskBytes: root.diskBytes,
      totalApparentBytes: root.apparentBytes,
      errorCount: root.errorCount,
      currentPath: targetPath,
      elapsedMs: 0,
      cancelled: false,
      done: true,
    };
  }

  target.children = [];
  const progress = await runScan(target, targetPath, targetDev, options, signal, onProgress);
  rededupTreeHardlinks(root);
  rollupTreeSizes(root);

  return {
    ...progress,
    totalDiskBytes: root.diskBytes,
    totalApparentBytes: root.apparentBytes,
    errorCount: root.errorCount,
  };
}
