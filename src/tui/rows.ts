/**
 * Iterative row builders for List (drill-down) and expandable Tree views.
 * Never recurses and never expands symlinks inline, preventing UI hangs or loops.
 */

import { isDir, isSymlink } from '../model/node.js';
import { getEffectiveBytes, getItemCount, getSortedChildren } from '../model/size.js';
import type { EntryNode } from '../model/types.js';
import type { TuiState } from './state.js';

export interface VisibleRow {
  node: EntryNode;
  depth: number;
  /** Tree connector prefix (empty string in List mode). */
  prefix: string;
  /** Effective byte count under the active size mode. */
  bytes: number;
  /** Share ratio relative to the parent directory (or root) in [0, 1]. */
  share: number;
  /** Descendant item count for directories. */
  items: number;
  /** True if this node is an expandable real directory currently expanded. */
  expanded: boolean;
}

function matchesSearch(node: EntryNode, queryLower: string): boolean {
  if (queryLower.length === 0) return true;
  if (node.name.toLowerCase().includes(queryLower)) return true;
  if (node.linkTarget !== undefined && node.linkTarget.toLowerCase().includes(queryLower)) {
    return true;
  }
  return false;
}

/** Builds visible rows for drill-down List view (immediate children of currentDir). */
function buildListRows(state: TuiState): VisibleRow[] {
  const sorted = getSortedChildren(
    state.currentDir,
    state.sortField,
    state.sortDirection,
    state.sizeMode,
  );
  const queryLower = state.searchQuery.trim().toLowerCase();
  const parentTotal = Math.max(0, getEffectiveBytes(state.currentDir, state.sizeMode));
  const maxSiblingBytes = sorted.reduce(
    (max, child) => Math.max(max, getEffectiveBytes(child, state.sizeMode)),
    0,
  );
  const denominator = parentTotal > 0 ? parentTotal : maxSiblingBytes;

  const rows: VisibleRow[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const node = sorted[i];
    if (!node) continue;
    if (!matchesSearch(node, queryLower)) continue;

    const bytes = getEffectiveBytes(node, state.sizeMode);
    rows.push({
      node,
      depth: 0,
      prefix: '',
      bytes,
      share: denominator > 0 ? Math.min(1, bytes / denominator) : 0,
      items: isDir(node) ? getItemCount(node) : 0,
      expanded: false,
    });
  }
  return rows;
}

interface TreeStackItem {
  node: EntryNode;
  depth: number;
  ancestorPrefix: string;
  isLast: boolean;
  isRootItem: boolean;
  parentBytes: number;
}

/**
 * Builds visible rows for expandable Tree view using an explicit stack.
 * Symlink nodes are always treated as leaves to prevent infinite visual loops.
 */
function buildTreeRows(state: TuiState): VisibleRow[] {
  const root = state.currentDir;
  const queryLower = state.searchQuery.trim().toLowerCase();
  const branch = state.ascii ? '|-- ' : '├── ';
  const lastBranch = state.ascii ? '`-- ' : '└── ';
  const pipe = state.ascii ? '|   ' : '│   ';
  const blank = '    ';

  const rows: VisibleRow[] = [];
  const rootBytes = getEffectiveBytes(root, state.sizeMode);

  const stack: TreeStackItem[] = [
    {
      node: root,
      depth: 0,
      ancestorPrefix: '',
      isLast: true,
      isRootItem: true,
      parentBytes: rootBytes,
    },
  ];

  while (stack.length > 0) {
    const item = stack.pop();
    if (!item) continue;

    const { node, depth, ancestorPrefix, isLast, isRootItem, parentBytes } = item;
    const isRealDir = isDir(node) && !isSymlink(node);
    const expanded = isRealDir && (state.expandedDirs.has(node) || isRootItem);
    const bytes = getEffectiveBytes(node, state.sizeMode);

    if (isRootItem || matchesSearch(node, queryLower)) {
      const prefix = isRootItem
        ? ''
        : `${ancestorPrefix}${isLast ? lastBranch : branch}`;

      rows.push({
        node,
        depth,
        prefix,
        bytes,
        share: parentBytes > 0 ? Math.min(1, bytes / parentBytes) : 0,
        items: isRealDir ? getItemCount(node) : 0,
        expanded,
      });
    }

    if (!expanded) continue;

    const children = getSortedChildren(
      node,
      state.sortField,
      state.sortDirection,
      state.sizeMode,
    );
    const nextAncestorPrefix = isRootItem
      ? ''
      : `${ancestorPrefix}${isLast ? blank : pipe}`;

    // Push children in reverse so the first sorted child is popped first.
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i];
      if (!child) continue;
      stack.push({
        node: child,
        depth: depth + 1,
        ancestorPrefix: nextAncestorPrefix,
        isLast: i === children.length - 1,
        isRootItem: false,
        parentBytes: bytes,
      });
    }
  }

  return rows;
}

/** Builds the active viewport row array for the current view mode. */
export function buildVisibleRows(state: TuiState): VisibleRow[] {
  return state.viewMode === 'tree' ? buildTreeRows(state) : buildListRows(state);
}
