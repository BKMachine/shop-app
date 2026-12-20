import type { Context, MiddlewareHandler } from 'hono';
import { matchedRoutes } from 'hono/route';
import {
  activeHttpRequests,
  buildRequestMetricLabels,
  getRequestDeviceDisplayName,
  httpRequestDuration,
  httpRequests,
  httpRequestsByDevice,
  shouldTrackRequest,
} from '../../metrics.js';
import type { AppEnv } from '../context.js';

/**
 * The pattern of the route that answered, such as /api/parts/:id: the first matched route that
 * isn't path-wide middleware (whose paths end in a wildcard). Routes match in the order they were
 * added, so that is the one that ran.
 */
export function answeringRoutePath(c: Context): string | undefined {
  return matchedRoutes(c).find((route) => !route.path.includes('*'))?.path;
}

/** Counts and times each request, by route and status, and by device for known devices. */
const requestMetrics: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!shouldTrackRequest(c.req.path)) return next();

  activeHttpRequests.inc();
  const endTimer = httpRequestDuration.startTimer();
  try {
    await next();
  } finally {
    const labels = buildRequestMetricLabels({
      method: c.req.method,
      path: c.req.path,
      routePath: answeringRoutePath(c),
      status: c.res.status,
    });
    httpRequests.inc(labels);

    const deviceDisplayName = getRequestDeviceDisplayName(c.get('device'));
    if (deviceDisplayName) {
      httpRequestsByDevice.inc({ device_display_name: deviceDisplayName });
    }

    endTimer(labels);
    activeHttpRequests.dec();
  }
};

export default requestMetrics;
