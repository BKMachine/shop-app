import { Hono } from 'hono';
import {
  buildRequestMetricLabels,
  getRequestDeviceDisplayName,
  normalizeSocketDeviceDisplayName,
  resolveMetricRoute,
  shouldTrackRequest,
} from '../metrics.js';
import { answeringRoutePath } from '../server/middleware/requestMetrics.js';

function request(overrides: Partial<Parameters<typeof resolveMetricRoute>[0]> = {}) {
  return { method: 'GET', path: '/', status: 200, ...overrides };
}

describe('metrics helpers', () => {
  it('skips tracking metrics, health, static assets, and favicon requests', () => {
    expect(shouldTrackRequest('/metrics')).toBe(false);
    expect(shouldTrackRequest('/health')).toBe(false);
    expect(shouldTrackRequest('/images/parts/123/abc.png')).toBe(false);
    expect(shouldTrackRequest('/assets/app.js')).toBe(false);
    expect(shouldTrackRequest('/favicon.ico')).toBe(false);
    expect(shouldTrackRequest('/api/parts/123')).toBe(true);
    expect(shouldTrackRequest('')).toBe(true);
  });

  it('uses the matched route pattern for API endpoints', () => {
    expect(
      resolveMetricRoute(
        request({ path: '/api/parts/507f1f77bcf86cd799439011', routePath: '/api/parts/:id' }),
      ),
    ).toBe('/api/parts/:id');
  });

  it('collapses static file requests to stable buckets', () => {
    expect(resolveMetricRoute(request({ path: '/images/abc123.png' }))).toBe('/images/*');
    expect(resolveMetricRoute(request({ path: '/documents/packing-slip.pdf' }))).toBe(
      '/documents/*',
    );
    expect(resolveMetricRoute(request({ path: '/downloads/export.csv' }))).toBe('/downloads/*');
  });

  it('labels the web app’s pages as the frontend', () => {
    expect(resolveMetricRoute(request({ path: '/parts' }))).toBe('frontend');
  });

  it('labels unmatched requests without using raw URLs', () => {
    expect(
      resolveMetricRoute(
        request({ path: '/api/parts/does-not-exist', routePath: '/api/parts/:id', status: 404 }),
      ),
    ).toBe('unmatched');
  });

  it('builds request labels from request and response state', () => {
    expect(
      buildRequestMetricLabels(
        request({
          method: 'POST',
          path: '/api/customers',
          routePath: '/api/customers',
          status: 201,
        }),
      ),
    ).toEqual({ method: 'POST', route: '/api/customers', status: '201' });
  });

  it('returns the authenticated device display name for request grouping', () => {
    expect(getRequestDeviceDisplayName({ displayName: '  Front Desk Tablet ' })).toBe(
      'Front Desk Tablet',
    );
    expect(getRequestDeviceDisplayName({ displayName: '  ' })).toBeNull();
    expect(getRequestDeviceDisplayName(undefined)).toBeNull();
  });

  it('normalizes missing websocket device display names to a stable label', () => {
    expect(normalizeSocketDeviceDisplayName('  Shipping Kiosk  ')).toBe('Shipping Kiosk');
    expect(normalizeSocketDeviceDisplayName('   ')).toBe('unknown');
    expect(normalizeSocketDeviceDisplayName(undefined)).toBe('unknown');
  });
});

describe('answeringRoutePath', () => {
  /** An app shaped like the server's: path-wide middleware, a mounted router, and a fallback. */
  function app() {
    let seen: string | undefined;
    const api = new Hono();
    api.use('/reviews/*', async (_c, next) => next());
    api.get('/reviews', (c) => c.text('reviews'));
    api.get('/parts/search', (c) => c.text('search'));
    api.get('/parts/:id', (c) => c.text('part'));

    const root = new Hono();
    root.use(async (c, next) => {
      await next();
      seen = answeringRoutePath(c);
    });
    root.route('/api', api);
    root.get('*', (c) => c.text('page'));
    return { root, seen: () => seen };
  }

  it.each([
    ['/api/parts/507f1f77bcf86cd799439011', '/api/parts/:id'],
    ['/api/parts/search', '/api/parts/search'],
    ['/api/reviews', '/api/reviews'],
    ['/parts', undefined],
  ])('labels %s with %s', async (path, expected) => {
    const { root, seen } = app();
    await root.request(path);
    expect(seen()).toBe(expected);
  });
});
