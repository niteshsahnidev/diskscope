/**
 * Zero-dependency CLI argument parser and help text formatter.
 */

import * as path from 'node:path';
import {
  APP_NAME,
  APP_VERSION,
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_DEPTH,
  MAX_CONCURRENCY,
  MIN_CONCURRENCY,
} from './constants.js';
import type { ByteUnit, SizeMode, ViewMode } from './model/types.js';

export interface CliOptions {
  targetPath: string;
  sizeMode: SizeMode;
  byteUnit: ByteUnit;
  viewMode: ViewMode;
  followSymlinks: boolean;
  crossFs: boolean;
  concurrency: number;
  maxDepth: number;
  ascii: boolean;
  noColor: boolean;
  json: boolean;
  outputPath: string | null;
  help: boolean;
  version: boolean;
}

export type ParseResult =
  | { ok: true; options: CliOptions }
  | { ok: false; error: string };

export function formatHelpText(): string {
  return [
    `${APP_NAME} v${APP_VERSION} — Fast, read-only TUI disk usage analyzer`,
    '',
    'Usage:',
    `  ${APP_NAME} [options] [path]`,
    '  ds [options] [path]',
    '',
    'Options:',
    '  -t, --tree              Start in expandable Tree view instead of List view',
    '  -a, --apparent          Show apparent file size (st_size) instead of disk usage',
    '      --si                Use decimal SI units (GB/MB) instead of IEC (GiB/MiB)',
    '  -L, --follow-symlinks   Follow symlinked directories (with cycle & diamond guards)',
    '  -x, --cross-fs          Cross filesystem / mount boundaries',
    `  -c, --concurrency <n>   Max concurrent fs ops (${MIN_CONCURRENCY}-${MAX_CONCURRENCY}, default ${DEFAULT_CONCURRENCY})`,
    '  -d, --max-depth <n>     Limit scan depth (or JSON output depth)',
    '      --ascii             Use ASCII box-drawing & bar glyphs',
    '      --no-color          Disable ANSI colors',
    '      --json              Output scan result as JSON (non-interactive)',
    '  -o, --output <file>     Export JSON scan result to a file (implies --json)',
    '  -h, --help              Show this help message',
    '  -v, --version           Show version',
    '',
    'Notes:',
    '  Hidden files and dotfiles are ALWAYS included.',
    '  Symlinks are ALWAYS listed; cycles and bind mounts are safely prevented.',
    '  This tool is strictly read-only.',
  ].join('\n');
}

function parsePositiveInt(raw: string | undefined, flag: string, min: number, max: number): number {
  if (raw === undefined || raw.length === 0) {
    throw new Error(`Missing value for ${flag}`);
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error(`Invalid integer for ${flag}: ${raw}`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`Value for ${flag} must be between ${min} and ${max}`);
  }
  return value;
}

/** Parses `process.argv.slice(2)` into typed CliOptions. */
export function parseArgs(argv: readonly string[], cwd = process.cwd()): ParseResult {
  const options: CliOptions = {
    targetPath: cwd,
    sizeMode: 'disk',
    byteUnit: 'iec',
    viewMode: 'list',
    followSymlinks: false,
    crossFs: false,
    concurrency: DEFAULT_CONCURRENCY,
    maxDepth: DEFAULT_MAX_DEPTH,
    ascii: false,
    noColor: false,
    json: false,
    outputPath: null,
    help: false,
    version: false,
  };

  let positionalSet = false;
  let endOfFlags = false;

  try {
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];
      if (arg === undefined) continue;

      if (endOfFlags) {
        if (positionalSet) {
          return { ok: false, error: `Unexpected extra argument: ${arg}` };
        }
        options.targetPath = path.resolve(cwd, arg);
        positionalSet = true;
        continue;
      }

      if (arg === '--') {
        endOfFlags = true;
        continue;
      }

      if (!arg.startsWith('-') || arg === '-') {
        if (positionalSet) {
          return { ok: false, error: `Unexpected extra argument: ${arg}` };
        }
        options.targetPath = path.resolve(cwd, arg);
        positionalSet = true;
        continue;
      }

      // Support `--flag=value` syntax cleanly.
      const eqIdx = arg.indexOf('=');
      const flag = eqIdx >= 0 ? arg.slice(0, eqIdx) : arg;
      const inlineValue = eqIdx >= 0 ? arg.slice(eqIdx + 1) : undefined;
      const nextValue = (): string | undefined => {
        if (inlineValue !== undefined) return inlineValue;
        i++;
        return argv[i];
      };

      switch (flag) {
        case '-h':
        case '--help':
          options.help = true;
          break;
        case '-v':
        case '--version':
          options.version = true;
          break;
        case '-t':
        case '--tree':
          options.viewMode = 'tree';
          break;
        case '-a':
        case '--apparent':
          options.sizeMode = 'apparent';
          break;
        case '--si':
          options.byteUnit = 'si';
          break;
        case '-L':
        case '--follow-symlinks':
          options.followSymlinks = true;
          break;
        case '-x':
        case '--cross-fs':
          options.crossFs = true;
          break;
        case '--ascii':
          options.ascii = true;
          break;
        case '--no-color':
          options.noColor = true;
          break;
        case '--json':
          options.json = true;
          break;
        case '-o':
        case '--output': {
          const rawOut = nextValue();
          if (rawOut === undefined || rawOut.length === 0) {
            throw new Error(`Missing value for ${flag}`);
          }
          options.outputPath = path.resolve(cwd, rawOut);
          options.json = true;
          break;
        }
        case '-c':
        case '--concurrency':
          options.concurrency = parsePositiveInt(nextValue(), flag, MIN_CONCURRENCY, MAX_CONCURRENCY);
          break;
        case '-d':
        case '--max-depth':
          options.maxDepth = parsePositiveInt(nextValue(), flag, 0, 10_000);
          break;
        default:
          return { ok: false, error: `Unknown option: ${flag}` };
      }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  return { ok: true, options };
}
