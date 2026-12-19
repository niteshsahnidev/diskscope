/**
 * Hardlink deduplication registry and iterative tree re-dedup pass.
 *
 * Only files with nlink > 1 are tracked so memory usage stays minimal on typical
 * filesystems where ~99% of files have a single link.
 */

import { hasFlag, setFlag } from './node.js';
import { EntryFlags, type EntryNode } from './types.js';

/** Tracks `${dev}:${ino}` keys seen during a scan pass. */
export class HardlinkRegistry {
  private readonly seen = new Set<string>();

  /**
   * Records a hard-linked file's inode key. Returns `true` if this inode was
   * already counted elsewhere (so the caller should mark it `IsDeduped`).
   */
  markAndCheckDuplicate(devInoKey: string): boolean {
    if (this.seen.has(devInoKey)) {
      return true;
    }
    this.seen.add(devInoKey);
    return false;
  }

  get size(): number {
    return this.seen.size;
  }

  clear(): void {
    this.seen.clear();
  }
}

/**
 * Re-runs hardlink deduplication across the entire in-memory tree iteratively.
 * Called after a subtree rescan (`r`) so hardlinks shared between the rescanned
 * folder and sibling folders never drift or double-count disk usage.
 */
export function rededupTreeHardlinks(root: EntryNode): void {
  const registry = new HardlinkRegistry();
  const stack: EntryNode[] = [root];

  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) continue;

    if (hasFlag(node, EntryFlags.IsHardlink) && node.devInoKey !== undefined) {
      const dup = registry.markAndCheckDuplicate(node.devInoKey);
      setFlag(node, EntryFlags.IsDeduped, dup);
    }

    const children = node.children;
    if (children) {
      // Push in reverse so traversal order is deterministic (left-to-right).
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i];
        if (child) stack.push(child);
      }
    }
  }
}
