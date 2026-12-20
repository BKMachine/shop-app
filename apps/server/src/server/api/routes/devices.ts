import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import DeviceService from '../../../database/lib/device/device_service.js';
import ReviewService from '../../../database/lib/review/review_service.js';
import logger from '../../../logger.js';
import { isPrivateIp } from '../../../utilities/ip.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { getClientIp, requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { emitDeviceChanged } from '../../sockets.js';
import { invalid } from '../../validation.js';

const router = createRouter();

/**
 * A device as the app sees it: `isLan` is true for a request from the shop network, or when the
 * device is flagged as LAN in the database (an override for a device reaching in from outside).
 */
function withLanFlag(device: DeviceFields | { toObject(): DeviceFields }, clientIp: string | null) {
  const fields = 'toObject' in device ? device.toObject() : device;
  return { ...fields, isLan: Boolean(fields.isLan) || isPrivateIp(clientIp) };
}

const RegisterDeviceRequest = z.strictObject({
  deviceId: z.string().trim().min(1),
  displayName: z.string().trim().min(1).max(60),
  deviceType: z.enum(['pc', 'android', 'unknown']).default('unknown'),
});

router.post(
  '/devices/register',
  zValidator(
    'json',
    RegisterDeviceRequest,
    invalid(
      'Invalid device registration data provided.',
      'Invalid device registration data provided:',
    ),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const existing = await DeviceService.findDeviceById(data.deviceId);
    if (existing) throw new HttpError(409, 'This device is already registered.');

    const clientIp = getClientIp(c);
    const userAgent = c.req.header('user-agent') ?? null;

    const device = await DeviceService.addDevice({
      deviceId: data.deviceId,
      displayName: data.displayName,
      deviceType: data.deviceType,
      isAdmin: false,
      isLan: false,
      canViewReports: false,
      canReview: false,
      // It waits for an admin, who sees it in Review and in Settings, Devices.
      approved: false,
      blocked: false,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      lastIp: clientIp,
      lastUserAgent: userAgent,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await ReviewService.raiseDeviceReview(device);
    logger.info(`Device registered, waiting for approval: ${device.displayName} (${clientIp})`);
    return c.json({ device: withLanFlag(device, clientIp) }, 201);
  },
);

router.get('/devices/me', requireKnownDevice, async (c) => {
  return c.json({
    device: withLanFlag(c.get('device'), c.get('deviceContext').clientIp),
  });
});

/**
 * What an admin may change on a device. Admin itself is left out on purpose: it is set in the
 * database by hand, so no device can make itself or another one an admin.
 */
export const DeviceSettingsRequest = z
  .strictObject({
    displayName: z.string().trim().min(1).max(60),
    /** Treat the device as on the shop LAN even when it reaches in from outside. */
    isLan: z.boolean(),
    canViewReports: z.boolean(),
    canReview: z.boolean(),
    approved: z.boolean(),
    blocked: z.boolean(),
  })
  .partial()
  .refine((update) => Object.keys(update).length > 0, { message: 'Nothing to change.' });

/** A device for the admin's list, marked when its last request came from off site. */
function forAdmin(device: { toObject(): DeviceFields; lastIp?: string | null }) {
  return { ...device.toObject(), offSite: Boolean(device.lastIp) && !isPrivateIp(device.lastIp) };
}

// Every device with its IP and browser, so admins only.
router.get('/devices', requireKnownDevice, requireAdmin, async (c) => {
  const devices = await DeviceService.listDevices();
  return c.json(devices.map(forAdmin));
});

router.patch(
  '/devices/:id',
  requireKnownDevice,
  requireAdmin,
  zValidator('param', z.object({ id: mongoObjectId }), invalid('Invalid device id.')),
  zValidator('json', DeviceSettingsRequest, invalid('Invalid device settings.')),
  async (c) => {
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');

    if (body.blocked) {
      if (id === c.get('deviceId')) throw new HttpError(400, 'A device cannot block itself.');
      const target = await DeviceService.findDeviceByDbId(id);
      if (target?.isAdmin) throw new HttpError(400, 'An admin device cannot be blocked.');
    }

    const device = await DeviceService.updateDeviceSettings(id, body);
    if (!device) throw new HttpError(404, 'No such device.');
    logger.info(
      `Device ${device.displayName} (${id}) changed by ${c.get('device').displayName}: ` +
        JSON.stringify(body),
    );
    // Approving lets it in; blocking one still waiting turns it away. Either answers its review.
    if (body.approved || (body.blocked && !device.approved)) {
      await ReviewService.closeDeviceReview(
        id,
        Boolean(body.approved),
        { deviceId: c.get('deviceId'), displayName: c.get('device').displayName },
        device.displayName,
      );
    }
    emitDeviceChanged(device.deviceId);
    return c.json(forAdmin(device));
  },
);

export default router;
