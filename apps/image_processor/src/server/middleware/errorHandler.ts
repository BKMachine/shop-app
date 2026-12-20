import { getErrorMessage, HttpError } from '@repo/utilities/errors';
import type { ErrorRequestHandler } from 'express';
import { MulterError } from 'multer';
import logger from '../../logger.js';

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const errorMessage = getErrorMessage(err);
  const stack = err instanceof Error ? err.stack : undefined;
  logger.error(stack ? `${errorMessage}\n${stack}` : errorMessage);

  const httpError =
    err instanceof HttpError
      ? err
      : err instanceof MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? new HttpError(413, 'Image upload too large', { cause: err, expose: true })
        : new HttpError(500, 'Internal server error', { cause: err });
  const message = httpError.expose ? httpError.message : 'Internal server error';

  res.status(httpError.status).json({
    error: message,
    code: httpError.code ?? null,
  });
};

export default errorHandler;
