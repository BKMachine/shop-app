import { HttpError } from '@repo/utilities/errors';
import type { Context, MiddlewareHandler } from 'hono';
import DeviceService from '../../database/lib/device/device_service.js';
import { type AppEnv, getClientIp, type KnownDeviceVariables } from '../context.js';

export { getClientIp };

const LAST_SEEN_UPDATE_INTERVAL_MS = 5 * 60 * 1000;
/** What a device still waiting for approval may do: read, not change. */
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Validates the `X-Device-Id` header, loads the corresponding device, and sets `device`,
 * `deviceId` and `deviceContext` on the context for the handlers after it. Routes that run it get
 * those typed as present.
 *
 * On failure it answers for missing, unknown, blocked, unapproved or view-only devices itself.
 */
export const requireKnownDevice = knownDeviceMiddleware({ allowReadOnly: false });

/**
 * `requireKnownDevice` for printing: a view-only device may print labels and travelers, since
 * printing changes nothing. A device waiting for approval still may not.
 */
export const requireKnownDeviceToPrint = knownDeviceMiddleware({ allowReadOnly: true });

function knownDeviceMiddleware(options: {
  allowReadOnly: boolean;
}): MiddlewareHandler<{ Variables: KnownDeviceVariables }> {
  return async (c, next) => {
    const refusal = await admitDevice(c, options);
    if (refusal) return refusal;
    await next();
  };
}

async function admitDevice(
  c: Context<{ Variables: KnownDeviceVariables }>,
  options: { allowReadOnly: boolean },
) {
  const rawDeviceId = c.req.header('x-device-id')?.trim();

  if (!rawDeviceId) {
    return c.json({ error: 'missing_device_id', message: 'Missing X-Device-Id header.' }, 400);
  }

  const clientIp = getClientIp(c);
  const userAgent = c.req.header('user-agent') ?? null;

  const device = await DeviceService.findDeviceById(rawDeviceId);

  if (!device) {
    return c.json(
      { error: 'device_not_registered', message: 'This device is not registered.' },
      403,
    );
  }

  if (device.blocked) {
    return c.json({ error: 'device_blocked', message: 'This device is blocked.' }, 403);
  }

  // A device waiting for approval can look but not change anything.
  if (!device.approved && !READ_METHODS.has(c.req.method)) {
    return c.json({ error: 'device_not_approved', message: 'This device is not approved.' }, 403);
  }

  // An admin set it to view only.
  if (device.readOnly && !options.allowReadOnly && !READ_METHODS.has(c.req.method)) {
    return c.json({ error: 'device_read_only', message: 'This device is view only.' }, 403);
  }

  c.set('device', device);
  c.set('deviceId', device._id.toString());
  c.set('deviceContext', { deviceId: rawDeviceId, clientIp, userAgent });

  const now = Date.now();
  const lastSeenTime = device.lastSeenAt?.getTime() ?? 0;

  const shouldUpdateLastSeen = now - lastSeenTime >= LAST_SEEN_UPDATE_INTERVAL_MS;
  const shouldUpdateIp = (clientIp ?? null) !== (device.lastIp ?? null);
  const shouldUpdateUserAgent = (userAgent ?? null) !== (device.lastUserAgent ?? null);

  if (shouldUpdateLastSeen || shouldUpdateIp || shouldUpdateUserAgent) {
    const update: Record<string, unknown> = {};
    if (shouldUpdateLastSeen) update.lastSeenAt = new Date(now);
    if (shouldUpdateIp) update.lastIp = clientIp;
    if (shouldUpdateUserAgent) update.lastUserAgent = userAgent;
    DeviceService.updateDevice(device.deviceId, update);
  }

  return null;
}

/**
 * The known device of a request that went through `requireKnownDevice` by a path-wide `use()`,
 * where the route's own types don't know it ran.
 *
 * This is an internal invariant check, not a client auth response path: if the device is
 * missing, the middleware chain is misconfigured, so it throws a 500.
 */
export function knownDevice(c: Context<AppEnv>): KnownDeviceVariables {
  const device = c.get('device');
  const deviceId = c.get('deviceId');
  const deviceContext = c.get('deviceContext');
  if (!device || !deviceId || !deviceContext) {
    throw new HttpError(500, 'Known device context was expected but is missing.');
  }
  return { device, deviceId, deviceContext };
}

/** Requires the known device to be an admin. Must run after `requireKnownDevice`. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get('device')?.isAdmin) {
    throw new HttpError(403, 'Forbidden: admin access required.');
  }

  await next();
};

/**
 * Requires the known device to be an admin or flagged to work the review queue. Must run after
 * `requireKnownDevice`.
 */
export const requireReviewer: MiddlewareHandler<AppEnv> = async (c, next) => {
  const device = c.get('device');
  if (!device?.isAdmin && !device?.canReview) {
    throw new HttpError(403, 'Forbidden: review access required.');
  }

  await next();
};
