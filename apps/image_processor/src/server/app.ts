import { honoLogger } from '@repo/utilities/logger';
import { Hono } from 'hono';
import logger from '../logger.js';
import api from './api/index.js';
import errorHandler from './middleware/errorHandler.js';
import { type AppEnv, forwardedFor, jsonBody } from './request.js';

// Not strict, so a trailing slash still reaches the route, as it did with Express.
const app = new Hono<AppEnv>({ strict: false });

// The container's health check asks every 30 seconds.
app.use(honoLogger(logger, { skip: (c) => c.req.path === '/health' }));
app.use(jsonBody());

app.use(async (c, next) => {
  const ips = forwardedFor(c);
  if (ips.length) logger.info(ips.join(', '));
  await next();
});

app.get('/health', (c) => c.json({ status: 'ok' }));

app.route('/api', api);

app.notFound((c) => c.json({ error: 'Not found', code: null }, 404));
app.onError(errorHandler);

export default app;
