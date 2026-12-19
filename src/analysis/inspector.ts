/**
 * Deep on-demand analysis for any selected EntryNode.
 * Runs iteratively so arbitrarily deep subtrees cannot overflow the JS stack.
 */

import * as path from 'node:path';
import { INSPECTOR_TOP_EXTENSIONS, INSPECTOR_TOP_FILES } from '../constants.js';
import {
  getNodePath,
  isDir,
  isHardlink,
  isHidden,
  isSymlink,
} from '../model/node.js';
import { getEffectiveBytes } from '../model/size.js';
import type {
  EntryNode,
  ExtensionStat,
  InspectorReport,
  LargestFileStat,
  SizeMode,
  SymlinkInfo,
} from '../model/types.js';

interface StackFrame {
  node: EntryNode;
  depth: number;
}

/** Extracts a normalized lowercase extension key (or `[no ext]`). */
function getExtensionKey(name: string): string {
  // Dotfiles like `.gitignore` have no extension unless there is a second dot (`.env.local`).
  if (name.startsWith('.') && name.indexOf('.', 1) === -1) {
    return '[dotfile]';
  }
  const ext = path.extname(name);
  return ext.length > 0 ? ext.toLowerCase() : '[no ext]';
}

/** Maintains a small sorted top-N list without sorting the entire subtree. */
function insertTopFile(
  list: LargestFileStat[],
  candidate: LargestFileStat,
  limit: number,
  sizeMode: SizeMode,
): void {
  const candidateSize = sizeMode === 'disk' ? candidate.diskBytes : candidate.apparentBytes;
  if (list.length === limit) {
    const smallest = list[limit - 1];
    if (smallest) {
      const smallestSize = sizeMode === 'disk' ? smallest.diskBytes : smallest.apparentBytes;
      if (candidateSize <= smallestSize) return;
    }
  }

  let insertAt = list.length;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    const itemSize = sizeMode === 'disk' ? item.diskBytes : item.apparentBytes;
    if (candidateSize > itemSize) {
      insertAt = i;
      break;
    }
  }

  list.splice(insertAt, 0, candidate);
  if (list.length > limit) {
    list.length = limit;
  }
}

/**
 * Computes a detailed InspectorReport for `target` without touching the filesystem.
 * Optional `symlinkInfo` can be attached when probed asynchronously.
 */
export function buildInspectorReport(
  target: EntryNode,
  rootPath: string,
  sizeMode: SizeMode,
  symlinkInfo?: SymlinkInfo,
): InspectorReport {
  const targetPath = getNodePath(target, rootPath);
  const extMap = new Map<string, ExtensionStat>();
  const largestFiles: LargestFileStat[] = [];

  let hiddenCount = isHidden(target) ? 1 : 0;
  let hardlinkCount = isHardlink(target) ? 1 : 0;
  let maxDepth = 0;

  if (isDir(target)) {
    const stack: StackFrame[] = [{ node: target, depth: 0 }];

    while (stack.length > 0) {
      const frame = stack.pop();
      if (!frame) continue;

      if (frame.depth > maxDepth) maxDepth = frame.depth;

      const children = frame.node.children;
      if (!children) continue;

      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (!child) continue;

        if (isHidden(child)) hiddenCount++;
        if (isHardlink(child)) hardlinkCount++;

        if (isDir(child)) {
          stack.push({ node: child, depth: frame.depth + 1 });
        } else if (!isSymlink(child)) {
          const ext = getExtensionKey(child.name);
          const existing = extMap.get(ext);
          if (existing) {
            existing.diskBytes += child.diskBytes;
            existing.apparentBytes += child.apparentBytes;
            existing.fileCount += 1;
          } else {
            extMap.set(ext, {
              extension: ext,
              diskBytes: child.diskBytes,
              apparentBytes: child.apparentBytes,
              fileCount: 1,
            });
          }

          insertTopFile(
            largestFiles,
            {
              node: child,
              path: getNodePath(child, rootPath),
              diskBytes: child.diskBytes,
              apparentBytes: child.apparentBytes,
            },
            INSPECTOR_TOP_FILES,
            sizeMode,
          );
        }
      }
    }
  } else if (!isSymlink(target)) {
    const ext = getExtensionKey(target.name);
    extMap.set(ext, {
      extension: ext,
      diskBytes: target.diskBytes,
      apparentBytes: target.apparentBytes,
      fileCount: 1,
    });
  }

  const topExtensions = Array.from(extMap.values())
    .sort((a, b) => {
      const aSize = sizeMode === 'disk' ? a.diskBytes : a.apparentBytes;
      const bSize = sizeMode === 'disk' ? b.diskBytes : b.apparentBytes;
      return bSize - aSize;
    })
    .slice(0, INSPECTOR_TOP_EXTENSIONS);

  const report: InspectorReport = {
    node: target,
    path: targetPath,
    diskBytes: target.diskBytes,
    apparentBytes: target.apparentBytes,
    fileCount: target.fileCount,
    dirCount: target.dirCount,
    symlinkCount: target.symlinkCount,
    hiddenCount,
    hardlinkCount,
    errorCount: target.errorCount,
    maxDepth,
    topExtensions,
    largestFiles,
  };
  if (symlinkInfo !== undefined) {
    report.symlink = symlinkInfo;
  }
  return report;
}

/** Returns the effective byte size of an ExtensionStat for sorting/bars. */
export function getExtensionBytes(stat: ExtensionStat, sizeMode: SizeMode): number {
  return sizeMode === 'disk' ? stat.diskBytes : stat.apparentBytes;
}

/** Convenience wrapper to read a report's headline byte total in the active mode. */
export function getReportBytes(report: InspectorReport, sizeMode: SizeMode): number {
  return getEffectiveBytes(report.node, sizeMode);
}
