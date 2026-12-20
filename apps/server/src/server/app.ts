import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { honoLogger } from '@repo/utilities/logger';
import { Hono } from 'hono';
import { documentDir, imageDir } from '../directories.js';
import logger from '../logger.js';
import { metricsRegistry } from '../metrics.js';
import api from './api/index.js';
import { type AppEnv, forwardedFor, jsonBodyLimit } from './context.js';
import mcp from './mcp/index.js';
import errorHandler from './middleware/errorHandler.js';
import requestMetrics from './middleware/requestMetrics.js';
import { staticFiles } from './middleware/staticFiles.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverRootDir = path.resolve(__dirname, '../..');

// Not strict, so a trailing slash still reaches the route, as it did with Express.
const app = new Hono<AppEnv>({ strict: false });

app.use(
  honoLogger(logger, {
    // Health checks and metrics scrapes arrive every few seconds and say nothing.
    skip: (c) => c.req.path === '/health' || c.req.path === '/metrics',
  }),
);
app.use(requestMetrics);
app.use(jsonBodyLimit());

app.use(async (c, next) => {
  const ips = forwardedFor(c);
  if (ips.length) logger.info(ips.join(', '));
  await next();
});

const wwwDir = path.join(serverRootDir, '../', 'www', 'dist');
const downloadsDir = path.join(serverRootDir, 'public', 'downloads');

app.get('/health', (c) => c.json({ status: 'ok' }));

app.get('/metrics', async (c) =>
  c.body(await metricsRegistry.metrics(), 200, { 'Content-Type': metricsRegistry.contentType }),
);

app.route('/api', api);
app.route('/mcp', mcp);
app.use('/images/*', staticFiles({ root: imageDir, prefix: '/images' }));
app.use('/documents/*', staticFiles({ root: documentDir, prefix: '/documents' }));
app.use('/downloads/*', staticFiles({ root: downloadsDir, prefix: '/downloads' }));

if (process.env.NODE_ENV === 'production') {
  // The web app: its files, and its page for every other path, so its router can take over.
  const indexPage = staticFiles({ path: path.join(wwwDir, 'index.html') });
  app.get('/', indexPage);
  app.use('*', staticFiles({ root: wwwDir }));
  app.get('*', indexPage);
}

app.notFound((c) => c.json({ error: 'Not found' }, 404));
app.onError(errorHandler);

export default app;
