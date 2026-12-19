/**
 * Terminal text safety and display-width utilities.
 * Handles ANSI stripping/sanitization, CJK/emoji wide characters, and safe truncation.
 */

/** Matches ANSI CSI/OSC escape sequences so rendered rows can be measured accurately. */
const ANSI_ESCAPE_RE = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_])/g;

/**
 * Replaces control characters and escape sequences in untrusted strings (such as
 * filenames) with printable placeholders so they cannot corrupt the terminal screen.
 */
export function sanitizeText(input: string): string {
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    // C0 controls (0x00-0x1F), DEL (0x7F), and C1 controls (0x80-0x9F)
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      if (code === 0x1b) {
        out += '^[';
      } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
        out += ' ';
      } else {
        out += '?';
      }
    } else {
      out += input[i];
    }
  }
  return out;
}

/**
 * Returns the approximate terminal column width (0, 1, or 2) of a Unicode code point.
 */
export function charDisplayWidth(codePoint: number): number {
  if (codePoint === 0) return 0;
  if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint < 0xa0)) return 0;

  // Combining diacritical marks and variation selectors
  if (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0x1ab0 && codePoint <= 0x1aff) ||
    (codePoint >= 0x1dc0 && codePoint <= 0x1dff) ||
    (codePoint >= 0x20d0 && codePoint <= 0x20ff) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xfe20 && codePoint <= 0xfe2f) ||
    codePoint === 0x200d || // zero-width joiner
    codePoint === 0x200b || // zero-width space
    codePoint === 0x200c ||
    codePoint === 0xfeff
  ) {
    return 0;
  }

  // East Asian Wide / Fullwidth and common emoji blocks
  if (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    codePoint === 0x2329 ||
    codePoint === 0x232a ||
    (codePoint >= 0x2e80 && codePoint <= 0x303e) ||
    (codePoint >= 0x3040 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1f64f) ||
    (codePoint >= 0x1f680 && codePoint <= 0x1f6ff) ||
    (codePoint >= 0x1f900 && codePoint <= 0x1f9ff) ||
    (codePoint >= 0x1fa70 && codePoint <= 0x1faff) ||
    (codePoint >= 0x20000 && codePoint <= 0x2fffd) ||
    (codePoint >= 0x30000 && codePoint <= 0x3fffd)
  ) {
    return 2;
  }

  return 1;
}

/** Removes ANSI escape codes from a string. */
export function stripAnsi(input: string): string {
  return input.replace(ANSI_ESCAPE_RE, '');
}

/** Calculates the visible terminal column width of a string (ignoring ANSI codes). */
export function stringWidth(input: string): number {
  const plain = stripAnsi(input);
  let width = 0;
  for (const ch of plain) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined) {
      width += charDisplayWidth(cp);
    }
  }
  return width;
}

/**
 * Truncates plain text to fit within `maxWidth` terminal columns, appending
 * `ellipsis` when clipped without splitting surrogate pairs or wide glyphs.
 */
export function truncateToWidth(input: string, maxWidth: number, ellipsis = '…'): string {
  if (maxWidth <= 0) return '';
  if (stringWidth(input) <= maxWidth) return input;

  const ellipsisWidth = stringWidth(ellipsis);
  if (maxWidth <= ellipsisWidth) {
    return ellipsis.slice(0, maxWidth);
  }

  const budget = maxWidth - ellipsisWidth;
  let width = 0;
  let out = '';

  for (const ch of input) {
    const cp = ch.codePointAt(0);
    const chWidth = cp === undefined ? 0 : charDisplayWidth(cp);
    if (width + chWidth > budget) break;
    out += ch;
    width += chWidth;
  }

  return out + ellipsis;
}

/**
 * Truncates a long path in the middle so both its root context and leaf folder
 * remain visible (e.g., `/home/…/projects/diskscope`).
 */
export function truncateMiddle(input: string, maxWidth: number, ellipsis = '…'): string {
  if (maxWidth <= 0) return '';
  if (stringWidth(input) <= maxWidth) return input;

  const ellipsisWidth = stringWidth(ellipsis);
  if (maxWidth <= ellipsisWidth + 2) {
    return truncateToWidth(input, maxWidth, ellipsis);
  }

  const chars = Array.from(input);
  const available = maxWidth - ellipsisWidth;
  const headBudget = Math.floor(available * 0.35);
  const tailBudget = available - headBudget;

  let head = '';
  let headWidth = 0;
  for (const ch of chars) {
    const w = charDisplayWidth(ch.codePointAt(0) ?? 0);
    if (headWidth + w > headBudget) break;
    head += ch;
    headWidth += w;
  }

  let tail = '';
  let tailWidth = 0;
  for (let i = chars.length - 1; i >= 0; i--) {
    const ch = chars[i] ?? '';
    const w = charDisplayWidth(ch.codePointAt(0) ?? 0);
    if (tailWidth + w > tailBudget) break;
    tail = ch + tail;
    tailWidth += w;
  }

  return `${head}${ellipsis}${tail}`;
}

/** Pads a string on the right with spaces to exact visible column width. */
export function padRightToWidth(input: string, width: number): string {
  const w = stringWidth(input);
  if (w >= width) return input;
  return input + ' '.repeat(width - w);
}

/** Pads a string on the left with spaces to exact visible column width. */
export function padLeftToWidth(input: string, width: number): string {
  const w = stringWidth(input);
  if (w >= width) return input;
  return ' '.repeat(width - w) + input;
}
