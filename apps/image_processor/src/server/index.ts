import { Server } from 'node:http';
import { listen } from '@repo/utilities/http';
import logger from '../logger.js';
import app from './app.js';

let close: (() => Promise<void>) | undefined;

export function start(): void {
  close = listen(new Server(app), logger);
}

export async function stop(): Promise<void> {
  await close?.();
}
