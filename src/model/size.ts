/**
 * Iterative bottom-up size rollup and lazy sorting for EntryNode trees.
 * Avoids recursion so arbitrarily deep directory trees cannot overflow the JS stack.
 */

import { hasFlag } from './node.js';
import {
  EntryFlags,
  type EntryNode,
  type SizeMode,
  type SortDirection,
  type SortField,
} from './types.js';

/** Returns the display/ranking byte count for a node under the selected size mode. */
export function getEffectiveBytes(node: EntryNode, mode: SizeMode): number {
  return mode === 'disk' ? node.diskBytes : node.apparentBytes;
}

/** Returns total descendant item count (files + dirs + symlinks) for a directory node. */
export function getItemCount(node: EntryNode): number {
  return node.fileCount + node.dirCount + node.symlinkCount;
}

/**
 * Recomputes `diskBytes`, `apparentBytes`, and item/error counts bottom-up across
 * the entire tree rooted at `root` using an explicit post-order stack.
 */
export function rollupTreeSizes(root: EntryNode): void {
  const visitStack: EntryNode[] = [root];
  const postOrder: EntryNode[] = [];

  while (visitStack.length > 0) {
    const node = visitStack.pop();
    if (!node) continue;
    postOrder.push(node);

    const children = node.children;
    if (children) {
      for (let i = 0; i < children.length; i++) {
        const child = children[i];
        if (child) visitStack.push(child);
      }
    }
  }

  for (let i = postOrder.length - 1; i >= 0; i--) {
    const node = postOrder[i];
    if (!node) continue;

    if (!hasFlag(node, EntryFlags.IsDir)) {
      node.diskBytes = hasFlag(node, EntryFlags.IsDeduped) ? 0 : node.ownDiskBytes;
      node.apparentBytes = node.ownApparentBytes;
      node.fileCount = 0;
      node.dirCount = 0;
      node.symlinkCount = 0;
      node.errorCount = hasFlag(node, EntryFlags.HasError) ? 1 : 0;
      continue;
    }

    let disk = node.ownDiskBytes;
    let apparent = node.ownApparentBytes;
    let files = 0;
    let dirs = 0;
    let symlinks = 0;
    let errors = hasFlag(node, EntryFlags.HasError) ? 1 : 0;

    const children = node.children;
    if (children) {
      for (let j = 0; j < children.length; j++) {
        const child = children[j];
        if (!child) continue;

        disk += child.diskBytes;
        apparent += child.apparentBytes;
        errors += child.errorCount;

        if (hasFlag(child, EntryFlags.IsSymlink)) {
          symlinks += 1;
        } else if (hasFlag(child, EntryFlags.IsDir)) {
          dirs += 1 + child.dirCount;
          files += child.fileCount;
          symlinks += child.symlinkCount;
        } else {
          files += 1;
        }
      }
    }

    node.diskBytes = disk;
    node.apparentBytes = apparent;
    node.fileCount = files;
    node.dirCount = dirs;
    node.symlinkCount = symlinks;
    node.errorCount = errors;
    node.sortDirty = true;
  }
}

/**
 * Returns a sorted copy of `dir.children` according to the active sort options.
 * Does not mutate `dir.children` so caller order remains predictable.
 */
export function getSortedChildren(
  dir: EntryNode,
  field: SortField,
  direction: SortDirection,
  sizeMode: SizeMode,
): EntryNode[] {
  const children = dir.children;
  if (!children || children.length === 0) return [];

  const sign = direction === 'asc' ? 1 : -1;
  const copy = children.slice();

  copy.sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'size':
        cmp = getEffectiveBytes(a, sizeMode) - getEffectiveBytes(b, sizeMode);
        break;
      case 'name':
        cmp = a.name.localeCompare(b.name);
        break;
      case 'items':
        cmp = getItemCount(a) - getItemCount(b);
        break;
      case 'mtime':
        cmp = a.mtimeMs - b.mtimeMs;
        break;
    }

    if (cmp !== 0) return cmp * sign;
    // Deterministic tie-breaker: directories first, then alphabetical name.
    const aDir = hasFlag(a, EntryFlags.IsDir) ? 0 : 1;
    const bDir = hasFlag(b, EntryFlags.IsDir) ? 0 : 1;
    if (aDir !== bDir) return aDir - bDir;
    return a.name.localeCompare(b.name);
  });

  return copy;
}
