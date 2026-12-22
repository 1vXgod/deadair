import type { ApiErrorBody, ApiErrorCode } from '@deadair/shared';
import type { FastifyError, FastifyInstance } from 'fastify';
import { AppError } from '../errors.js';

function body(
  code: ApiErrorCode,
  message: string,
  extra: Pick<AppError, 'fields' | 'retryAfterSeconds'> = {},
): ApiErrorBody {
  return {
    error: {
      code,
      message,
      ...(extra.fields ? { fields: extra.fields } : {}),
      ...(extra.retryAfterSeconds !== undefined
        ? { retryAfterSeconds: extra.retryAfterSeconds }
        : {}),
    },
  };
}

const FASTIFY_CODES: Record<string, ApiErrorCode> = {
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  FST_ERR_CTP_BODY_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  FST_ERR_CTP_EMPTY_JSON_BODY: 'BAD_REQUEST',
  FST_ERR_CTP_INVALID_JSON_BODY: 'BAD_REQUEST',
};

/** Every error leaves the API in the shared `{ error: { code, message } }` shape. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler<FastifyError | AppError>((error, request, reply) => {
    if (error instanceof AppError) {
      if (error.retryAfterSeconds !== undefined) {
        void reply.header('retry-after', String(error.retryAfterSeconds));
      }
      return reply.status(error.statusCode).send(body(error.code, error.message, error));
    }

    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'unhandled error');
      return reply.status(500).send(body('INTERNAL_ERROR', 'Something went wrong on our side.'));
    }

    const code: ApiErrorCode =
      (error.code && FASTIFY_CODES[error.code]) ||
      (status === 404 ? 'NOT_FOUND' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST');
    return reply.status(status).send(body(code, error.message));
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send(body('NOT_FOUND', 'Not found.')),
  );
}
