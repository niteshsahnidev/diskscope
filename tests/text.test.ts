import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatBytes, formatCount, formatDuration, formatMode, renderBar } from '../src/util/format.js';
import {
  sanitizeText,
  stringWidth,
  truncateMiddle,
  truncateToWidth,
} from '../src/util/text.js';

describe('text utilities', () => {
  it('sanitizes ANSI escape sequences and control chars in untrusted filenames', () => {
    const dirty = 'bad\x1b[31mfile\nname\t\x00.txt';
    const clean = sanitizeText(dirty);
    assert.equal(clean.includes('\x1b'), false);
    assert.equal(clean.includes('\n'), false);
    assert.equal(clean.includes('\t'), false);
    assert.equal(clean.includes('\x00'), false);
    assert.equal(clean.includes('^[['), true);
  });

  it('measures CJK and emoji widths correctly', () => {
    assert.equal(stringWidth('hello'), 5);
    assert.equal(stringWidth('日本語'), 6);
    assert.equal(stringWidth('\x1b[1mbold\x1b[0m'), 4);
  });

  it('truncates to display width without exceeding maxWidth', () => {
    assert.equal(truncateToWidth('abcdef', 6), 'abcdef');
    const clipped = truncateToWidth('abcdefghij', 6);
    assert.ok(stringWidth(clipped) <= 6);
    assert.ok(clipped.endsWith('…'));

    const cjk = truncateToWidth('日本語テスト', 7);
    assert.ok(stringWidth(cjk) <= 7);
    assert.ok(cjk.endsWith('…'));
  });

  it('truncates long paths in the middle preserving start and end', () => {
    const longPath = '/home/user/very/deep/nested/project/diskscope';
    const mid = truncateMiddle(longPath, 24);
    assert.ok(stringWidth(mid) <= 24);
    assert.ok(mid.startsWith('/home'));
    assert.ok(mid.endsWith('diskscope'));
    assert.ok(mid.includes('…'));
  });
});

describe('format utilities', () => {
  it('formats IEC and SI bytes accurately', () => {
    assert.equal(formatBytes(0, 'iec'), '0 B');
    assert.equal(formatBytes(1024, 'iec'), '1.00 KiB');
    assert.equal(formatBytes(1000, 'si'), '1.00 KB');
    assert.equal(formatBytes(5 * 1024 * 1024, 'iec'), '5.00 MiB');
  });

  it('formats compact counts, durations, modes, and bars', () => {
    assert.equal(formatCount(42), '42');
    assert.equal(formatCount(1250), '1.3k');
    assert.equal(formatCount(48300), '48k');
    assert.equal(formatDuration(450), '450ms');
    assert.equal(formatDuration(1400), '1.4s');
    assert.equal(formatDuration(125_000), '2m 05s');
    assert.equal(formatMode(0o755, true, false), 'drwxr-xr-x');
    assert.equal(formatMode(0o644, false, false), '-rw-r--r--');
    assert.equal(renderBar(0.5, 10, true), '#####-----');
    assert.equal(stringWidth(renderBar(0.5, 10, false)), 10);
  });
});
