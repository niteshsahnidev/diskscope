/**
 * Safe symlink inspection helpers using readlink, stat, and realpath.
 * Never recurses indefinitely; catches ELOOP, ENOENT, and EACCES cleanly.
 */

import * as fs from 'node:fs/promises';
import { POSIX_BLOCK_BYTES } from '../constants.js';
import type { SymlinkInfo } from '../model/types.js';
import { getErrorCode } from './errors.js';

/** Reads a symlink's raw link target without following it. */
export async function safeReadlink(linkPath: string): Promise<{ target?: string; errorCode?: string }> {
  try {
    const target = await fs.readlink(linkPath);
    return { target };
  } catch (err) {
    return { errorCode: getErrorCode(err) };
  }
}

/**
 * Probes a symlink's target metadata on demand (for broken-link badges, target
 * sizing in the Inspector, and safe canonical navigation).
 */
export async function probeSymlink(linkPath: string, knownTarget?: string): Promise<SymlinkInfo> {
  let target = knownTarget;
  if (target === undefined) {
    const read = await safeReadlink(linkPath);
    if (read.target === undefined) {
      return {
        target: '<unreadable>',
        broken: true,
        errorCode: read.errorCode ?? 'ERROR',
      };
    }
    target = read.target;
  }

  try {
    const [resolvedPath, stat] = await Promise.all([
      fs.realpath(linkPath),
      fs.stat(linkPath, { bigint: true }),
    ]);
    return {
      target,
      resolvedPath,
      targetIsDir: stat.isDirectory(),
      targetDiskBytes: Number(stat.blocks * POSIX_BLOCK_BYTES),
      targetApparentBytes: Number(stat.size),
      broken: false,
    };
  } catch (err) {
    return {
      target,
      broken: true,
      errorCode: getErrorCode(err),
    };
  }
}

/** Resolves a path canonically, returning an error code instead of throwing on ELOOP/ENOENT. */
export async function safeRealpath(targetPath: string): Promise<{ path?: string; errorCode?: string }> {
  try {
    const resolved = await fs.realpath(targetPath);
    return { path: resolved };
  } catch (err) {
    return { errorCode: getErrorCode(err) };
  }
}
