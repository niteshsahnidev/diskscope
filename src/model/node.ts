/**
 * EntryNode factory, bit-flag predicates, and path reconstruction helpers.
 */

import * as path from 'node:path';
import { EntryFlags, type EntryFlag, type EntryNode } from './types.js';

export interface CreateNodeInit {
  name: string;
  parent: EntryNode | null;
  flags?: number;
  ownDiskBytes?: number;
  ownApparentBytes?: number;
  mtimeMs?: number;
  mode?: number;
  linkTarget?: string;
  errorCode?: string;
  nlink?: number;
  devInoKey?: string;
}

/** Creates a compact EntryNode with sensible zero defaults. */
export function createNode(init: CreateNodeInit): EntryNode {
  const ownDisk = init.ownDiskBytes ?? 0;
  const ownApparent = init.ownApparentBytes ?? 0;
  const node: EntryNode = {
    name: init.name,
    parent: init.parent,
    flags: init.flags ?? EntryFlags.None,
    diskBytes: ownDisk,
    apparentBytes: ownApparent,
    ownDiskBytes: ownDisk,
    ownApparentBytes: ownApparent,
    fileCount: 0,
    dirCount: 0,
    symlinkCount: 0,
    errorCount: 0,
    mtimeMs: init.mtimeMs ?? 0,
    mode: init.mode ?? 0,
  };
  if (init.linkTarget !== undefined) node.linkTarget = init.linkTarget;
  if (init.errorCode !== undefined) node.errorCode = init.errorCode;
  if (init.nlink !== undefined) node.nlink = init.nlink;
  if (init.devInoKey !== undefined) node.devInoKey = init.devInoKey;
  return node;
}

export function hasFlag(node: EntryNode, flag: EntryFlag): boolean {
  return (node.flags & flag) !== 0;
}

export function setFlag(node: EntryNode, flag: EntryFlag, enabled: boolean): void {
  if (enabled) {
    node.flags |= flag;
  } else {
    node.flags &= ~flag;
  }
}

export const isDir = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsDir);
export const isSymlink = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsSymlink);
export const isHidden = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsHidden);
export const isHardlink = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsHardlink);
export const isDeduped = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsDeduped);
export const isBrokenLink = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsBrokenLink);
export const isCycle = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsCycle);
export const isDupRef = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsDupRef);
export const isMountPoint = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsMountPoint);
export const isSpecial = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsSpecial);
export const hasError = (n: EntryNode): boolean => hasFlag(n, EntryFlags.HasError);
export const isExpanded = (n: EntryNode): boolean => hasFlag(n, EntryFlags.IsExpanded);

/**
 * Reconstructs the full filesystem path for a node relative to `rootPath`
 * without storing full path strings on every node (huge memory savings).
 */
export function getNodePath(node: EntryNode, rootPath: string): string {
  const segments: string[] = [];
  let cursor: EntryNode | null = node;
  while (cursor !== null && cursor.parent !== null) {
    segments.push(cursor.name);
    cursor = cursor.parent;
  }
  if (segments.length === 0) return rootPath;
  segments.reverse();
  return path.join(rootPath, ...segments);
}

/** Computes the depth of a node relative to the scanned root (root = 0). */
export function nodeDepth(node: EntryNode): number {
  let depth = 0;
  let cursor: EntryNode | null = node.parent;
  while (cursor !== null) {
    depth++;
    cursor = cursor.parent;
  }
  return depth;
}

/** Returns true if `ancestor` is `node` itself or an ancestor of `node`. */
export function isSameOrAncestor(ancestor: EntryNode, node: EntryNode): boolean {
  let cursor: EntryNode | null = node;
  while (cursor !== null) {
    if (cursor === ancestor) return true;
    cursor = cursor.parent;
  }
  return false;
}

/**
 * Attempts to locate an existing canonical node inside `root` matching `targetPath`.
 * Used to jump directly to an existing node when navigating into a symlink to an
 * already-scanned directory (preventing breadcrumb loops like `/a/self/self/...`).
 */
export function findNodeByPath(root: EntryNode, rootPath: string, targetPath: string): EntryNode | null {
  const normalizedRoot = path.resolve(rootPath);
  const normalizedTarget = path.resolve(targetPath);

  if (normalizedTarget === normalizedRoot) return root;
  const rel = path.relative(normalizedRoot, normalizedTarget);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  const parts = rel.split(path.sep).filter(Boolean);
  let cursor: EntryNode = root;
  for (const part of parts) {
    const next = cursor.children?.find((child) => child.name === part);
    if (!next) return null;
    cursor = next;
  }
  return cursor;
}
