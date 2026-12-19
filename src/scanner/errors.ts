/**
 * Typed filesystem error helpers so scanner and symlink modules handle OS error
 * codes consistently without losing type safety or swallowing unexpected failures.
 */

export function isErrnoException(err: unknown): err is NodeJS.ErrnoException {
  return err instanceof Error && 'code' in err;
}

/** Extracts a short uppercase POSIX error code (e.g., `EACCES`, `ENOENT`, `ELOOP`). */
export function getErrorCode(err: unknown): string {
  if (isErrnoException(err) && typeof err.code === 'string' && err.code.length > 0) {
    return err.code;
  }
  if (err instanceof Error && err.name) {
    return err.name;
  }
  return 'ERROR';
}

/** Errors expected when scanning live, restricted, or mutating filesystems. */
export const EXPECTED_FS_ERRORS = new Set([
  'EACCES',
  'EPERM',
  'ENOENT',
  'ENOTDIR',
  'ELOOP',
  'ESTALE',
  'EIO',
  'EBUSY',
  'ENAMETOOLONG',
  'EINVAL',
]);
