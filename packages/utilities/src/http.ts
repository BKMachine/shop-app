import type { Server } from 'node:http';
import { createHttpTerminator } from 'http-terminator';
import type { Logger } from 'winston';

/**
 * Starts an app's HTTP server on `PORT` (3000 if unset) and returns a function that closes it,
 * letting requests already under way finish first.
 */
export function listen(server: Server, logger: Logger): () => Promise<void> {
  const port = process.env.PORT || 3000;
  const terminator = createHttpTerminator({ server });
  server.listen(port, () => {
    logger.info(`Listening on port ${port}`);
  });
  return async () => {
    await terminator.terminate();
    logger.info('Server connections closed');
  };
}
