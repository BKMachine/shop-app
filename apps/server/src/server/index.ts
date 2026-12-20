import { Server } from 'node:http';
import { listen } from '@repo/utilities/http';
import logger from '../logger.js';
import app from './app.js';
import sockets from './sockets.js';

let close: (() => Promise<void>) | undefined;

export function start(): void {
  const server = new Server(app);
  sockets(server);
  close = listen(server, logger);
}

export async function stop(): Promise<void> {
  await close?.();
}
