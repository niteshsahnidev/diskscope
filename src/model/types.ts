/**
 * Core data types and bit-flag definitions shared across scanner, analysis, and TUI.
 * Kept free of I/O so model and UI layers remain strictly pure and testable.
 */

/** Compact bit flags stored on each EntryNode to minimize per-file memory overhead. */
export const EntryFlags = {
  None: 0,
  IsDir: 1 << 0,
  IsSymlink: 1 << 1,
  IsHidden: 1 << 2,
  IsHardlink: 1 << 3,
  IsDeduped: 1 << 4,
  IsBrokenLink: 1 << 5,
  IsCycle: 1 << 6,
  IsDupRef: 1 << 7,
  IsMountPoint: 1 << 8,
  IsSpecial: 1 << 9,
  HasError: 1 << 10,
  IsExpanded: 1 << 11,
  IsScanning: 1 << 12,
} as const;

export type EntryFlag = (typeof EntryFlags)[keyof typeof EntryFlags];

/**
 * Represents a single filesystem entry (directory, file, symlink, or special node).
 * Optional properties are allocated only when relevant (e.g., dirs, symlinks, errors)
 * so leaf files stay compact in memory across large directory trees.
 */
export interface EntryNode {
  name: string;
  parent: EntryNode | null;
  flags: number;
  /** Disk bytes allocated on disk (blocks * 512, hardlink-deduplicated). */
  diskBytes: number;
  /** Apparent file size (st_size). */
  apparentBytes: number;
  /** Raw own disk bytes (blocks * 512) before hardlink deduplication. */
  ownDiskBytes: number;
  /** Raw own apparent bytes (st_size). */
  ownApparentBytes: number;
  /** Aggregated descendant counts (for directories). */
  fileCount: number;
  dirCount: number;
  symlinkCount: number;
  errorCount: number;
  mtimeMs: number;
  mode: number;
  // Lazily attached metadata (omitted on ordinary files)
  children?: EntryNode[];
  linkTarget?: string;
  errorCode?: string;
  nlink?: number;
  /** Exact BigInt `${dev}:${ino}` string stored only for dirs and nlink > 1 files. */
  devInoKey?: string;
  /** True when the entry's child list needs re-sorting before display. */
  sortDirty?: boolean;
}

export type SizeMode = 'disk' | 'apparent';
export type ByteUnit = 'iec' | 'si';
export type SortField = 'size' | 'name' | 'items' | 'mtime';
export type SortDirection = 'desc' | 'asc';
export type ViewMode = 'list' | 'tree';

export interface ScanOptions {
  /** Absolute path to begin scanning. */
  rootPath: string;
  /** Follow symlinked directories with cycle & diamond deduplication. */
  followSymlinks: boolean;
  /** Descend into mounted filesystems with different st_dev. */
  crossFs: boolean;
  /** Maximum concurrent filesystem operations. */
  concurrency: number;
  /** Maximum directory depth (Infinity by default). */
  maxDepth: number;
}

export interface ScanProgress {
  scannedEntries: number;
  scannedDirs: number;
  totalDiskBytes: number;
  totalApparentBytes: number;
  errorCount: number;
  currentPath: string;
  elapsedMs: number;
  cancelled: boolean;
  done: boolean;
}

export type ScanEvent =
  | { type: 'progress'; progress: ScanProgress }
  | { type: 'done'; root: EntryNode; progress: ScanProgress };

export interface SymlinkInfo {
  target: string;
  resolvedPath?: string;
  targetIsDir?: boolean;
  targetDiskBytes?: number;
  targetApparentBytes?: number;
  broken: boolean;
  errorCode?: string;
}

export interface ExtensionStat {
  extension: string;
  diskBytes: number;
  apparentBytes: number;
  fileCount: number;
}

export interface LargestFileStat {
  node: EntryNode;
  path: string;
  diskBytes: number;
  apparentBytes: number;
}

export interface InspectorReport {
  node: EntryNode;
  path: string;
  diskBytes: number;
  apparentBytes: number;
  fileCount: number;
  dirCount: number;
  symlinkCount: number;
  hiddenCount: number;
  hardlinkCount: number;
  errorCount: number;
  maxDepth: number;
  topExtensions: ExtensionStat[];
  largestFiles: LargestFileStat[];
  symlink?: SymlinkInfo;
}
