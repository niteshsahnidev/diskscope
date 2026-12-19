/**
 * Centralized defaults, limits, and rendering constants for diskscope.
 * Keeping tunable values here avoids magic numbers across modules.
 */

export const APP_NAME = 'diskscope';
export const APP_VERSION = '1.0.0';

/** POSIX disk block size reported by stat.blocks (always 512 bytes on POSIX). */
export const POSIX_BLOCK_BYTES = 512n;

/** Default bounded concurrency for async filesystem stat/opendir operations. */
export const DEFAULT_CONCURRENCY = 64;
export const MIN_CONCURRENCY = 1;
export const MAX_CONCURRENCY = 512;

/** Directory stream buffer size passed to fs.promises.opendir(). */
export const OPENDIR_BUFFER_SIZE = 64;

/** Minimum interval between TUI progress redraws during active scans (~12.5 Hz). */
export const PROGRESS_THROTTLE_MS = 80;

/** Maximum entries kept in the canonical symlink jump history stack. */
export const MAX_JUMP_HISTORY = 64;

/** Maximum depth when user specifies no explicit --max-depth. */
export const DEFAULT_MAX_DEPTH = Number.POSITIVE_INFINITY;

/** Inspector analysis limits. */
export const INSPECTOR_TOP_EXTENSIONS = 8;
export const INSPECTOR_TOP_FILES = 10;

/** Minimum terminal dimensions before showing a compact resize warning. */
export const MIN_TERMINAL_COLS = 40;
export const MIN_TERMINAL_ROWS = 10;

/** Layout column widths for narrow vs standard terminals. */
export const SIZE_COL_WIDTH = 10;
export const ITEMS_COL_WIDTH = 7;
export const BAR_WIDTH_STANDARD = 14;
export const BAR_WIDTH_COMPACT = 8;

/** Transient status toast duration (ms). */
export const TOAST_DURATION_MS = 3200;

/** Byte unit bases. */
export const IEC_BASE = 1024;
export const SI_BASE = 1000;
