import { Hono } from 'hono';
import type { AppEnv } from '../request.js';
import LabelRoutes from './routes/labels.js';
import ProcessRoutes from './routes/process.js';

const api = new Hono<AppEnv>({ strict: false });

api.get('/', (c) => c.json({ message: 'Welcome to the image processor API' }));

api.route('/labels', LabelRoutes);
api.route('/process', ProcessRoutes);

export default api;
