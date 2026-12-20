import { createServer } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { listen } from '@repo/utilities/http';
import logger from '../logger.js';
import app from './app.js';
import sockets from './socket.io.js';

let close: (() => Promise<void>) | undefined;

export function start(): void {
  const server = createServer(getRequestListener(app.fetch));
  sockets(server);
  close = listen(server, logger);
}

export async function stop(): Promise<void> {
  await close?.();
}
