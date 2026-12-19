/**
 * ANSI escape sequence helpers and color palette for the zero-dep TUI engine.
 * Automatically degrades to plain text when `useColor` is false or NO_COLOR is set.
 */

export const ANSI = {
  ALT_SCREEN_ENTER: '\x1b[?1049h',
  ALT_SCREEN_EXIT: '\x1b[?1049l',
  CURSOR_HIDE: '\x1b[?25l',
  CURSOR_SHOW: '\x1b[?25h',
  SYNC_START: '\x1b[?2026h',
  SYNC_END: '\x1b[?2026l',
  CLEAR_SCREEN: '\x1b[2J\x1b[H',
  CLEAR_LINE: '\x1b[K',
  RESET: '\x1b[0m',
  moveTo: (row: number, col: number): string => `\x1b[${row};${col}H`,
} as const;

export type StyleFn = (text: string) => string;

export interface Palette {
  readonly enabled: boolean;
  readonly bold: StyleFn;
  readonly dim: StyleFn;
  readonly headerBg: StyleFn;
  readonly accent: StyleFn;
  readonly dir: StyleFn;
  readonly symlink: StyleFn;
  readonly hidden: StyleFn;
  readonly warn: StyleFn;
  readonly danger: StyleFn;
  readonly selected: StyleFn;
  readonly barFill: StyleFn;
  readonly barEmpty: StyleFn;
  readonly badge: StyleFn;
  readonly treeGuide: StyleFn;
  readonly ok: StyleFn;
}

const identity: StyleFn = (text) => text;

function wrap(open: string): StyleFn {
  return (text) => `${open}${text}${ANSI.RESET}`;
}

/** Creates an ANSI color palette respecting NO_COLOR and explicit flags. */
export function createPalette(useColor: boolean): Palette {
  if (!useColor) {
    return {
      enabled: false,
      bold: identity,
      dim: identity,
      headerBg: identity,
      accent: identity,
      dir: identity,
      symlink: identity,
      hidden: identity,
      warn: identity,
      danger: identity,
      selected: identity,
      barFill: identity,
      barEmpty: identity,
      badge: identity,
      treeGuide: identity,
      ok: identity,
    };
  }

  return {
    enabled: true,
    bold: wrap('\x1b[1m'),
    dim: wrap('\x1b[2m'),
    headerBg: wrap('\x1b[1;38;5;231;48;5;24m'),
    accent: wrap('\x1b[38;5;75m'),
    dir: wrap('\x1b[1;38;5;111m'),
    symlink: wrap('\x1b[38;5;80m'),
    hidden: wrap('\x1b[2;38;5;248m'),
    warn: wrap('\x1b[38;5;214m'),
    danger: wrap('\x1b[1;38;5;203m'),
    selected: wrap('\x1b[48;5;237;38;5;231m'),
    barFill: wrap('\x1b[38;5;75m'),
    barEmpty: wrap('\x1b[38;5;239m'),
    badge: wrap('\x1b[38;5;245m'),
    treeGuide: wrap('\x1b[38;5;240m'),
    ok: wrap('\x1b[38;5;114m'),
  };
}

/** Returns true if terminal color output should be enabled by default. */
export function shouldUseColor(noColorFlag: boolean, stream: NodeJS.WriteStream): boolean {
  if (noColorFlag) return false;
  if (process.env['NO_COLOR'] !== undefined && process.env['NO_COLOR'] !== '') return false;
  if (process.env['TERM'] === 'dumb') return false;
  return stream.isTTY === true;
}
