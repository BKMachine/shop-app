import { getErrorMessage, HttpError } from '@repo/utilities/errors';
import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import logger from '../../logger.js';

/** Answers `{ error, code }`, with the message only when the error says it may be shown. */
const errorHandler: ErrorHandler = (err, c) => {
  const errorMessage = getErrorMessage(err);
  logger.error(err.stack ? `${errorMessage}\n${err.stack}` : errorMessage);

  const httpError =
    err instanceof HttpError
      ? err
      : err instanceof HTTPException
        ? new HttpError(err.status, err.message || 'Request failed', { cause: err })
        : new HttpError(500, 'Internal server error', { cause: err });
  const message = httpError.expose ? httpError.message : 'Internal server error';

  return c.json(
    { error: message, code: httpError.code ?? null },
    httpError.status as ContentfulStatusCode,
  );
};

export default errorHandler;
