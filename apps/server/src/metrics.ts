import client from '@prometheus-io/client';

const METRIC_PREFIX = 'shop_app_server_';
const METRIC_LABELS = ['method', 'route', 'status'] as const;
const DEVICE_REQUEST_LABELS = ['device_display_name'] as const;
const SOCKET_CONNECTION_LABELS = ['device_display_name'] as const;
const STATIC_ASSET_ROUTE_PREFIXES = ['/images', '/documents', '/downloads'] as const;

export const metricsRegistry = new client.Registry();

metricsRegistry.setDefaultLabels({
  app: 'shop-app-server',
});

client.collectDefaultMetrics({
  prefix: METRIC_PREFIX,
  register: metricsRegistry,
});

export const httpRequests = new client.Counter({
  name: `${METRIC_PREFIX}http_requests_total`,
  help: 'Total HTTP requests handled by the server.',
  labelNames: [...METRIC_LABELS],
  registers: [metricsRegistry],
});

export const httpRequestDuration = new client.Histogram({
  name: `${METRIC_PREFIX}http_request_duration_seconds`,
  help: 'HTTP request duration in seconds.',
  labelNames: [...METRIC_LABELS],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
  registers: [metricsRegistry],
});

export const activeHttpRequests = new client.Gauge({
  name: `${METRIC_PREFIX}http_requests_in_flight`,
  help: 'Current number of in-flight HTTP requests.',
  registers: [metricsRegistry],
});

export const httpRequestsByDevice = new client.Counter({
  name: `${METRIC_PREFIX}http_requests_by_device_total`,
  help: 'Total authenticated HTTP requests grouped by device display name.',
  labelNames: [...DEVICE_REQUEST_LABELS],
  registers: [metricsRegistry],
});

export const activeWebSocketConnections = new client.Gauge({
  name: `${METRIC_PREFIX}websocket_connections_active`,
  help: 'Current number of active websocket connections.',
  registers: [metricsRegistry],
});

export const webSocketConnectionsTotal = new client.Counter({
  name: `${METRIC_PREFIX}websocket_connections_total`,
  help: 'Total websocket connections grouped by resolved device display name.',
  labelNames: [...SOCKET_CONNECTION_LABELS],
  registers: [metricsRegistry],
});

type RequestMetricLabels = {
  method: string;
  route: string;
  status: string;
};

/** What a request's metrics are labelled by, read once it has been answered. */
export type RequestMetricInput = {
  method: string;
  /** The request's path, such as /api/parts/507f1f77bcf86cd799439011. */
  path: string;
  /** The pattern of the route that answered it, such as /api/parts/:id, if a route did. */
  routePath?: string;
  status: number;
};

export function shouldTrackRequest(path: string) {
  const normalizedPath = path || '/';

  if (normalizedPath === '/metrics' || normalizedPath === '/health') {
    return false;
  }

  if (normalizedPath === '/favicon.ico' || normalizedPath.startsWith('/favicon')) {
    return false;
  }

  if (normalizedPath === '/images' || normalizedPath.startsWith('/images/')) {
    return false;
  }

  if (normalizedPath === '/assets' || normalizedPath.startsWith('/assets/')) {
    return false;
  }

  return true;
}

/**
 * The route label for a request: the matched route's pattern, so ids don't make a label each;
 * static files collapsed to their folder; and anything else the web app's pages.
 */
export function resolveMetricRoute({ path, routePath, status }: RequestMetricInput) {
  if (status === 404) {
    return 'unmatched';
  }

  if (routePath) {
    return routePath;
  }

  for (const prefix of STATIC_ASSET_ROUTE_PREFIXES) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return `${prefix}/*`;
    }
  }

  return 'frontend';
}

export function buildRequestMetricLabels(input: RequestMetricInput): RequestMetricLabels {
  return {
    method: input.method,
    route: resolveMetricRoute(input),
    status: String(input.status),
  };
}

export function getRequestDeviceDisplayName(device: { displayName?: string } | null | undefined) {
  const displayName = device?.displayName?.trim();

  return displayName || null;
}

export function normalizeSocketDeviceDisplayName(displayName: string | null | undefined) {
  const normalized = displayName?.trim();

  return normalized || 'unknown';
}
