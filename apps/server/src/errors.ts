import type { ApiErrorCode, FieldErrors } from '@deadair/shared';

/** An error that maps directly to an API error response. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: ApiErrorCode;
  readonly fields?: FieldErrors;
  readonly retryAfterSeconds?: number;

  constructor(
    statusCode: number,
    code: ApiErrorCode,
    message: string,
    extra: { fields?: FieldErrors; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    if (extra.fields) this.fields = extra.fields;
    if (extra.retryAfterSeconds !== undefined) this.retryAfterSeconds = extra.retryAfterSeconds;
  }
}

export const unauthenticated = () =>
  new AppError(401, 'UNAUTHENTICATED', 'You need to be logged in to do that.');
