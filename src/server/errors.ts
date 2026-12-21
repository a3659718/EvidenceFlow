import 'server-only';

/** Error codes shared with the HTTP layer — see docs/API_SPEC.md §3. */
export type AppErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'PROJECT_LOCKED'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'NOT_IMPLEMENTED';

const STATUS: Record<AppErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PROJECT_LOCKED: 423,
  VALIDATION_FAILED: 422,
  RATE_LIMITED: 429,
  CONFLICT: 409,
  NOT_IMPLEMENTED: 501,
};

/**
 * The message is shown to the user, so it must never carry row contents,
 * file paths or SQL (docs/SECURITY.md T16). Details that help debugging go to
 * the server log, not into this object.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;

  constructor(code: AppErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'AppError';
    this.code = code;
    this.status = STATUS[code];
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
