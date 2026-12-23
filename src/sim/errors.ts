/**
 * Filesystem errors with the same codes and wording as Linux (strerror text),
 * so the messages players learn here are the ones they will meet on a real system.
 */
export type ErrCode = 'ENOENT' | 'ENOTDIR' | 'EISDIR' | 'EEXIST' | 'EACCES' | 'ENOTEMPTY' | 'EINVAL' | 'EBUSY' | 'EPERM';

export const STRERROR: Record<ErrCode, string> = {
  ENOENT: 'No such file or directory',
  ENOTDIR: 'Not a directory',
  EISDIR: 'Is a directory',
  EEXIST: 'File exists',
  EACCES: 'Permission denied',
  ENOTEMPTY: 'Directory not empty',
  EINVAL: 'Invalid argument',
  EBUSY: 'Device or resource busy',
  EPERM: 'Operation not permitted',
};

export class SimError extends Error {
  constructor(readonly code: ErrCode, readonly path = '') {
    super(STRERROR[code]);
    this.name = 'SimError';
  }
}

export function isSimError(e: unknown): e is SimError {
  return e instanceof SimError;
}
