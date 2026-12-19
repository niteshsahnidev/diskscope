/**
 * Structured JSON serializer for non-interactive `--json` output mode.
 */

import {
  hasError,
  isBrokenLink,
  isCycle,
  isDeduped,
  isDir,
  isDupRef,
  isHardlink,
  isHidden,
  isMountPoint,
  isSpecial,
  isSymlink,
} from '../model/node.js';
import type { EntryNode, ScanProgress } from '../model/types.js';

export interface JsonEntry {
  name: string;
  type: 'dir' | 'file' | 'symlink' | 'special';
  diskBytes: number;
  apparentBytes: number;
  fileCount?: number;
  dirCount?: number;
  symlinkCount?: number;
  errorCount?: number;
  hidden?: boolean;
  hardlink?: boolean;
  deduped?: boolean;
  nlink?: number;
  broken?: boolean;
  cycle?: boolean;
  dupRef?: boolean;
  mountPoint?: boolean;
  linkTarget?: string;
  errorCode?: string;
  children?: JsonEntry[];
}

export interface JsonReport {
  rootPath: string;
  summary: {
    diskBytes: number;
    apparentBytes: number;
    fileCount: number;
    dirCount: number;
    symlinkCount: number;
    errorCount: number;
    elapsedMs: number;
    cancelled: boolean;
  };
  tree: JsonEntry;
}

/** Serializes an EntryNode subtree iteratively up to `maxDepth` (Infinity = full tree). */
function serializeNode(node: EntryNode, maxDepth: number): JsonEntry {
  const buildShell = (n: EntryNode): JsonEntry => {
    const type: JsonEntry['type'] = isSymlink(n)
      ? 'symlink'
      : isDir(n)
        ? 'dir'
        : isSpecial(n)
          ? 'special'
          : 'file';

    const entry: JsonEntry = {
      name: n.name,
      type,
      diskBytes: n.diskBytes,
      apparentBytes: n.apparentBytes,
    };

    if (isDir(n)) {
      entry.fileCount = n.fileCount;
      entry.dirCount = n.dirCount;
      entry.symlinkCount = n.symlinkCount;
      entry.errorCount = n.errorCount;
    }
    if (isHidden(n)) entry.hidden = true;
    if (isHardlink(n)) entry.hardlink = true;
    if (isDeduped(n)) entry.deduped = true;
    if (n.nlink !== undefined) entry.nlink = n.nlink;
    if (isBrokenLink(n)) entry.broken = true;
    if (isCycle(n)) entry.cycle = true;
    if (isDupRef(n)) entry.dupRef = true;
    if (isMountPoint(n)) entry.mountPoint = true;
    if (n.linkTarget !== undefined) entry.linkTarget = n.linkTarget;
    if (hasError(n) && n.errorCode !== undefined) entry.errorCode = n.errorCode;

    return entry;
  };

  const rootEntry = buildShell(node);
  const stack: Array<{ src: EntryNode; dst: JsonEntry; depth: number }> = [
    { src: node, dst: rootEntry, depth: 0 },
  ];

  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) continue;
    if (frame.depth >= maxDepth) continue;

    const children = frame.src.children;
    if (!children || children.length === 0) continue;

    const outChildren: JsonEntry[] = [];
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!child) continue;
      const childEntry = buildShell(child);
      outChildren.push(childEntry);
      if (isDir(child) && child.children && child.children.length > 0) {
        stack.push({ src: child, dst: childEntry, depth: frame.depth + 1 });
      }
    }
    frame.dst.children = outChildren;
  }

  return rootEntry;
}

export function buildJsonReport(
  root: EntryNode,
  rootPath: string,
  progress: ScanProgress,
  maxDepth = Number.POSITIVE_INFINITY,
): JsonReport {
  return {
    rootPath,
    summary: {
      diskBytes: root.diskBytes,
      apparentBytes: root.apparentBytes,
      fileCount: root.fileCount,
      dirCount: root.dirCount,
      symlinkCount: root.symlinkCount,
      errorCount: root.errorCount,
      elapsedMs: progress.elapsedMs,
      cancelled: progress.cancelled,
    },
    tree: serializeNode(root, maxDepth),
  };
}
