/**
 * Pure formatting helpers for byte sizes, counts, durations, POSIX permissions,
 * percentages, and horizontal usage bars.
 */

import { IEC_BASE, SI_BASE } from '../constants.js';
import type { ByteUnit } from '../model/types.js';

const IEC_UNITS = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'] as const;
const SI_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

/**
 * Formats a byte count using binary IEC units (1024) or decimal SI units (1000).
 */
export function formatBytes(bytes: number, unit: ByteUnit = 'iec'): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';

  const base = unit === 'iec' ? IEC_BASE : SI_BASE;
  const labels = unit === 'iec' ? IEC_UNITS : SI_UNITS;

  if (bytes < base) {
    return `${Math.round(bytes)} B`;
  }

  let value = bytes;
  let unitIndex = 0;
  while (value >= base && unitIndex < labels.length - 1) {
    value /= base;
    unitIndex++;
  }

  const label = labels[unitIndex] ?? 'B';
  if (value >= 100) return `${value.toFixed(0)} ${label}`;
  if (value >= 10) return `${value.toFixed(1)} ${label}`;
  return `${value.toFixed(2)} ${label}`;
}

/** Formats an item count compactly (e.g., 342, 1.2k, 48.3k, 2.4M). */
export function formatCount(count: number): string {
  if (count < 1000) return String(count);
  if (count < 10_000) return `${(count / 1000).toFixed(1)}k`;
  if (count < 1_000_000) return `${Math.round(count / 1000)}k`;
  if (count < 10_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  return `${Math.round(count / 1_000_000)}M`;
}

/** Formats an elapsed duration in milliseconds. */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.floor(seconds % 60);
  return `${mins}m ${String(rem).padStart(2, '0')}s`;
}

/** Formats a ratio in [0, 1] as a human-readable percentage. */
export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return '0.0%';
  const pct = Math.min(100, ratio * 100);
  if (pct < 0.1) return '<0.1%';
  return `${pct.toFixed(1)}%`;
}

/** Formats a POSIX file mode integer as a symbolic string (e.g., `drwxr-xr-x`). */
export function formatMode(mode: number, isDir: boolean, isSymlink: boolean): string {
  const typeChar = isSymlink ? 'l' : isDir ? 'd' : '-';
  const triads = [
    (mode >> 6) & 0o7,
    (mode >> 3) & 0o7,
    mode & 0o7,
  ];
  const rwx = triads
    .map((t) => `${t & 4 ? 'r' : '-'}${t & 2 ? 'w' : '-'}${t & 1 ? 'x' : '-'}`)
    .join('');
  return typeChar + rwx;
}

/** Formats a millisecond timestamp as `YYYY-MM-DD HH:MM`. */
export function formatTimestamp(mtimeMs: number): string {
  if (!Number.isFinite(mtimeMs) || mtimeMs <= 0) return '—';
  const d = new Date(mtimeMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

/**
 * Renders a horizontal proportion bar using Unicode block elements or ASCII.
 */
export function renderBar(ratio: number, width: number, ascii: boolean): string {
  if (width <= 0) return '';
  const clamped = Number.isFinite(ratio) ? Math.max(0, Math.min(1, ratio)) : 0;
  const filledExact = clamped * width;
  const full = Math.floor(filledExact);
  const remainder = filledExact - full;

  if (ascii) {
    const hasHalf = remainder >= 0.35 && full < width;
    const empty = Math.max(0, width - full - (hasHalf ? 1 : 0));
    return '#'.repeat(full) + (hasHalf ? '+' : '') + '-'.repeat(empty);
  }

  const hasPartial = remainder >= 0.25 && full < width;
  const partialGlyph = remainder >= 0.65 ? '▓' : '▌';
  const empty = Math.max(0, width - full - (hasPartial ? 1 : 0));
  return '█'.repeat(full) + (hasPartial ? partialGlyph : '') + '░'.repeat(empty);
}
