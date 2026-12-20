import { createServer } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { listen } from '@repo/utilities/http';
import logger from '../logger.js';
import app from './app.js';

let close: (() => Promise<void>) | undefined;

export function start(): void {
  close = listen(createServer(getRequestListener(app.fetch)), logger);
}

export async function stop(): Promise<void> {
  await close?.();
}
