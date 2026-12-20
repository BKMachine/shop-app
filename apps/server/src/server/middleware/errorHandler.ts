import { getErrorMessage, HttpError } from '@repo/utilities/errors';
import type { ErrorRequestHandler } from 'express';
import logger from '../../logger.js';

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const errorMessage = getErrorMessage(err);
  const stack = err instanceof Error ? err.stack : undefined;
  logger.error(stack ? `${errorMessage}\n${stack}` : errorMessage);

  const httpError =
    err instanceof HttpError ? err : new HttpError(500, 'Internal server error', { cause: err });
  const message = httpError.expose ? httpError.message : 'Internal server error';

  res.status(httpError.status).json({ error: message });
};

export default errorHandler;
