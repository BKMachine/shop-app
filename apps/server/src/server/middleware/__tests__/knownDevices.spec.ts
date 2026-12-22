/// <reference types="jest" />

import { jest } from '@jest/globals';

const jestWithEsmMocks = jest as typeof jest & {
  unstable_mockModule: (
    moduleName: string,
    moduleFactory: () => Record<string, unknown>,
  ) => typeof jest;
};

const CLIENT_DEVICE_ID = 'c0ffee00-client-device-id';
const MONGO_ID = '6a8d052c729b2de8da450a2c';
const REGISTERED_AT = new Date('2026-08-25T12:00:00Z');

const findOne = jest.fn();
const updateOne = jest.fn(() => ({ exec: async () => ({ matchedCount: 1 }) }));

jestWithEsmMocks.unstable_mockModule('../../../database/lib/device/device_model.js', () => ({
  default: { findOne, updateOne },
}));

jestWithEsmMocks.unstable_mockModule('../../../logger.js', () => ({
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    http: jest.fn(),
  },
}));

const { Hono } = await import('hono');
const { requireAdmin, requireKnownDevice, requireKnownDeviceToPrint } = await import(
  '../knownDevices.js'
);
const { default: errorHandler } = await import('../errorHandler.js');

function storedDevice() {
  return {
    _id: { toString: () => MONGO_ID },
    deviceId: CLIENT_DEVICE_ID,
    displayName: 'Dave-PC',
    approved: true,
    blocked: false,
    isAdmin: false,
    lastSeenAt: REGISTERED_AT,
    lastIp: '10.1.1.1',
    lastUserAgent: 'old agent',
  };
}

/** An app with one route behind the middleware, answering with what it learned. */
function app() {
  const routes = new Hono();
  routes.all('/thing', requireKnownDevice, (c) =>
    c.json({ deviceId: c.get('deviceId'), context: c.get('deviceContext') }),
  );
  routes.all('/print', requireKnownDeviceToPrint, (c) => c.json({ ok: true }));
  routes.get('/admin', requireKnownDevice, requireAdmin, (c) => c.json({ ok: true }));
  routes.onError(errorHandler);
  return routes;
}

/** The socket the request arrived on, as @hono/node-server hands it to the app. */
const fromSocket = { incoming: { socket: { remoteAddress: '::ffff:10.20.1.50' } } };

function send(path: string, method = 'GET', headers: Record<string, string> = {}) {
  return app().request(
    path,
    {
      method,
      headers: { 'x-device-id': CLIENT_DEVICE_ID, 'user-agent': 'new agent', ...headers },
    },
    fromSocket,
  );
}

describe('requireKnownDevice', () => {
  beforeEach(() => {
    findOne.mockReset();
    updateOne.mockClear();
  });

  it('records last seen, IP and user agent against the device the client sent', async () => {
    findOne.mockReturnValue({ exec: async () => storedDevice() });

    const response = await send('/thing');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      deviceId: MONGO_ID,
      context: { deviceId: CLIENT_DEVICE_ID, clientIp: '10.20.1.50', userAgent: 'new agent' },
    });
    expect(updateOne).toHaveBeenCalledTimes(1);
    const [filter, update] = updateOne.mock.calls[0] as unknown as [
      Record<string, unknown>,
      { $set: Record<string, unknown> },
    ];
    // Devices are looked up by the client's own id, not the Mongo _id: with the _id nothing
    // matched and these fields never changed after registration.
    expect(filter).toEqual({ deviceId: CLIENT_DEVICE_ID });
    expect(update.$set.lastIp).toBe('10.20.1.50');
    expect(update.$set.lastUserAgent).toBe('new agent');
    expect((update.$set.lastSeenAt as Date).getTime()).toBeGreaterThan(REGISTERED_AT.getTime());
  });

  it('takes the client address from X-Forwarded-For in production only', async () => {
    findOne.mockReturnValue({ exec: async () => storedDevice() });
    const forwarded = { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' };

    const local = await send('/thing', 'GET', forwarded);
    expect(((await local.json()) as { context: { clientIp: string } }).context.clientIp).toBe(
      '10.20.1.50',
    );

    const env = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const proxied = await send('/thing', 'GET', forwarded);
      expect(((await proxied.json()) as { context: { clientIp: string } }).context.clientIp).toBe(
        '203.0.113.9',
      );
    } finally {
      process.env.NODE_ENV = env;
    }
  });

  it.each([
    ['no device id', { 'x-device-id': ' ' }, null, 400, 'missing_device_id'],
    ['an unknown device', {}, null, 403, 'device_not_registered'],
    ['a blocked device', {}, { blocked: true }, 403, 'device_blocked'],
  ])('turns away %s', async (_case, headers, stored, status, error) => {
    findOne.mockReturnValue({
      exec: async () => (stored ? { ...storedDevice(), ...stored } : null),
    });

    const response = await send('/thing', 'GET', headers);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error, message: expect.any(String) });
  });

  it('lets a device waiting for approval read, but not change anything', async () => {
    findOne.mockReturnValue({ exec: async () => ({ ...storedDevice(), approved: false }) });

    for (const method of ['GET', 'HEAD']) {
      expect((await send('/thing', method)).status).toBe(200);
    }

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await send('/thing', method);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(
        expect.objectContaining({ error: 'device_not_approved' }),
      );
    }
    // Printing isn't open to it either.
    expect((await send('/print', 'POST')).status).toBe(403);
  });

  it('lets a view-only device read and print, but not change anything', async () => {
    findOne.mockReturnValue({ exec: async () => ({ ...storedDevice(), readOnly: true }) });

    expect((await send('/thing', 'GET')).status).toBe(200);
    expect((await send('/print', 'POST')).status).toBe(200);

    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const response = await send('/thing', method);
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual(expect.objectContaining({ error: 'device_read_only' }));
    }
  });

  it('turns a blocked device away from printing too', async () => {
    findOne.mockReturnValue({ exec: async () => ({ ...storedDevice(), blocked: true }) });
    expect((await send('/print', 'POST')).status).toBe(403);
  });
});

describe('requireAdmin', () => {
  it('answers 403 for a device that is not an admin', async () => {
    findOne.mockReturnValue({ exec: async () => storedDevice() });
    const response = await send('/admin');
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Forbidden: admin access required.' });
  });

  it('lets an admin through', async () => {
    findOne.mockReturnValue({ exec: async () => ({ ...storedDevice(), isAdmin: true }) });
    expect((await send('/admin')).status).toBe(200);
  });
});
