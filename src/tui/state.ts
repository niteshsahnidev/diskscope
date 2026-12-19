/**
 * Pure TUI state container and navigation helpers.
 * All state transitions are decoupled from terminal I/O so they are directly unit-testable.
 */

import { MAX_JUMP_HISTORY, TOAST_DURATION_MS } from '../constants.js';
import { isDir, isSymlink } from '../model/node.js';
import type {
  ByteUnit,
  EntryNode,
  InspectorReport,
  ScanProgress,
  SizeMode,
  SortDirection,
  SortField,
  ViewMode,
} from '../model/types.js';

export type OverlayMode = 'none' | 'inspector' | 'help';

export interface JumpEntry {
  node: EntryNode;
  cursorName: string | undefined;
}

export interface ToastMessage {
  message: string;
  expiresAt: number;
}

export interface TuiState {
  root: EntryNode;
  rootPath: string;
  currentDir: EntryNode;
  viewMode: ViewMode;
  sizeMode: SizeMode;
  byteUnit: ByteUnit;
  sortField: SortField;
  sortDirection: SortDirection;
  cursor: number;
  scrollOffset: number;
  /** Remembers the last highlighted child name per visited directory. */
  cursorMemory: WeakMap<EntryNode, string>;
  /** Bounded stack for returning from canonical symlink jumps. */
  jumpStack: JumpEntry[];
  /** Expanded directory nodes for Tree mode (never stores symlinks!). */
  expandedDirs: Set<EntryNode>;
  searchActive: boolean;
  searchQuery: string;
  overlay: OverlayMode;
  showHiddenBadges: boolean;
  ascii: boolean;
  progress: ScanProgress;
  scanning: boolean;
  inspectorReport: InspectorReport | null;
  inspectorScroll: number;
  toast: ToastMessage | null;
}

export interface InitialStateOptions {
  root: EntryNode;
  rootPath: string;
  sizeMode: SizeMode;
  byteUnit: ByteUnit;
  viewMode: ViewMode;
  ascii: boolean;
  progress: ScanProgress;
  scanning: boolean;
}

const SORT_ORDER: readonly SortField[] = ['size', 'name', 'items', 'mtime'];

export function createInitialState(opts: InitialStateOptions): TuiState {
  const expandedDirs = new Set<EntryNode>([opts.root]);
  return {
    root: opts.root,
    rootPath: opts.rootPath,
    currentDir: opts.root,
    viewMode: opts.viewMode,
    sizeMode: opts.sizeMode,
    byteUnit: opts.byteUnit,
    sortField: 'size',
    sortDirection: 'desc',
    cursor: 0,
    scrollOffset: 0,
    cursorMemory: new WeakMap(),
    jumpStack: [],
    expandedDirs,
    searchActive: false,
    searchQuery: '',
    overlay: 'none',
    showHiddenBadges: true,
    ascii: opts.ascii,
    progress: opts.progress,
    scanning: opts.scanning,
    inspectorReport: null,
    inspectorScroll: 0,
    toast: null,
  };
}

/** Keeps cursor and scrollOffset strictly inside `[0, rowCount - 1]`. */
export function clampViewport(state: TuiState, rowCount: number, viewportHeight: number): void {
  if (rowCount <= 0) {
    state.cursor = 0;
    state.scrollOffset = 0;
    return;
  }

  state.cursor = Math.max(0, Math.min(state.cursor, rowCount - 1));

  const visibleHeight = Math.max(1, viewportHeight);
  if (state.cursor < state.scrollOffset) {
    state.scrollOffset = state.cursor;
  } else if (state.cursor >= state.scrollOffset + visibleHeight) {
    state.scrollOffset = state.cursor - visibleHeight + 1;
  }

  const maxOffset = Math.max(0, rowCount - visibleHeight);
  state.scrollOffset = Math.max(0, Math.min(state.scrollOffset, maxOffset));
}

/** Cycles sort field or toggles ascending/descending direction. */
export function cycleSort(state: TuiState, reverse: boolean): void {
  if (reverse) {
    state.sortDirection = state.sortDirection === 'desc' ? 'asc' : 'desc';
    return;
  }
  const idx = SORT_ORDER.indexOf(state.sortField);
  const next = SORT_ORDER[(idx + 1) % SORT_ORDER.length] ?? 'size';
  state.sortField = next;
  state.sortDirection = next === 'name' ? 'asc' : 'desc';
}

/** Moves `currentDir` into a real child directory, remembering previous selection. */
export function navigateIntoDir(
  state: TuiState,
  target: EntryNode,
  selectedName: string | undefined,
): void {
  if (!isDir(target) || isSymlink(target)) return;
  if (selectedName !== undefined) {
    state.cursorMemory.set(state.currentDir, selectedName);
  }
  state.currentDir = target;
  state.cursor = 0;
  state.scrollOffset = 0;
  state.searchQuery = '';
  state.searchActive = false;
}

/**
 * Jumps to a canonical directory resolved from a symlink, pushing the origin
 * onto a bounded jump stack so pressing Back returns cleanly without looping.
 */
export function jumpToCanonicalDir(
  state: TuiState,
  target: EntryNode,
  originCursorName: string | undefined,
): void {
  if (!isDir(target) || target === state.currentDir) return;
  if (state.jumpStack.length >= MAX_JUMP_HISTORY) {
    state.jumpStack.shift();
  }
  state.jumpStack.push({ node: state.currentDir, cursorName: originCursorName });
  state.currentDir = target;
  state.cursor = 0;
  state.scrollOffset = 0;
  state.searchQuery = '';
  state.searchActive = false;
}

/** Moves back to the jump origin (if any) or parent directory. */
export function navigateUp(state: TuiState): string | undefined {
  const jump = state.jumpStack.pop();
  if (jump !== undefined) {
    state.currentDir = jump.node;
    state.searchQuery = '';
    state.searchActive = false;
    return jump.cursorName;
  }

  const parent = state.currentDir.parent;
  if (parent === null) return undefined;

  const previousName = state.currentDir.name;
  state.currentDir = parent;
  state.searchQuery = '';
  state.searchActive = false;
  return state.cursorMemory.get(parent) ?? previousName;
}

/** Toggles inline expansion of a real directory node in Tree view. */
export function toggleExpandNode(state: TuiState, node: EntryNode): boolean {
  // Never expand symlinks inline so self-referencing links can never loop the UI.
  if (!isDir(node) || isSymlink(node)) return false;

  if (state.expandedDirs.has(node)) {
    if (node === state.root) return false;
    state.expandedDirs.delete(node);
  } else {
    state.expandedDirs.add(node);
  }
  return true;
}

/** Collapses every expanded directory except the current root. */
export function collapseAllDirs(state: TuiState): void {
  state.expandedDirs.clear();
  state.expandedDirs.add(state.currentDir);
}

/** Displays a temporary non-blocking toast notification in the status bar. */
export function setToast(state: TuiState, message: string, now = Date.now()): void {
  state.toast = { message, expiresAt: now + TOAST_DURATION_MS };
}

/** Returns the active toast text if it has not expired yet. */
export function getActiveToast(state: TuiState, now = Date.now()): string | null {
  if (state.toast === null) return null;
  if (now >= state.toast.expiresAt) {
    state.toast = null;
    return null;
  }
  return state.toast.message;
}
