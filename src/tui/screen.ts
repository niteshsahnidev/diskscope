/**
 * Differential terminal screen renderer using alternate screen buffer and
 * DEC 2026 synchronized output to eliminate flicker.
 */

import { ANSI } from './ansi.js';

export interface TerminalSize {
  rows: number;
  cols: number;
}

export class Screen {
  private prevLines: string[] = [];
  private active = false;
  private resizeListener: (() => void) | null = null;

  constructor(private readonly stream: NodeJS.WriteStream = process.stdout) {}

  getSize(): TerminalSize {
    return {
      rows: Math.max(1, this.stream.rows || 24),
      cols: Math.max(1, this.stream.columns || 80),
    };
  }

  enter(onResize: () => void): void {
    if (this.active) return;
    this.active = true;
    this.prevLines = [];
    this.resizeListener = () => {
      this.invalidate();
      onResize();
    };
    this.stream.on('resize', this.resizeListener);
    this.stream.write(ANSI.ALT_SCREEN_ENTER + ANSI.CURSOR_HIDE + ANSI.CLEAR_SCREEN);
  }

  /** Forces the next render to redraw every row (e.g., after terminal resize). */
  invalidate(): void {
    this.prevLines = [];
  }

  /** Writes only rows that changed since the previous frame. */
  render(lines: readonly string[]): void {
    if (!this.active) return;

    const { rows } = this.getSize();
    const total = Math.max(rows, lines.length, this.prevLines.length);
    const chunks: string[] = [];

    for (let i = 0; i < total; i++) {
      if (i >= rows) break;
      const next = lines[i] ?? '';
      const prev = this.prevLines[i];
      if (next !== prev) {
        chunks.push(`${ANSI.moveTo(i + 1, 1)}${next}${ANSI.CLEAR_LINE}`);
      }
    }

    this.prevLines = lines.slice(0, rows);

    if (chunks.length > 0) {
      this.stream.write(ANSI.SYNC_START + chunks.join('') + ANSI.SYNC_END);
    }
  }

  exit(): void {
    if (!this.active) return;
    this.active = false;
    if (this.resizeListener !== null) {
      this.stream.off('resize', this.resizeListener);
      this.resizeListener = null;
    }
    this.stream.write(ANSI.RESET + ANSI.CURSOR_SHOW + ANSI.ALT_SCREEN_EXIT);
  }
}
