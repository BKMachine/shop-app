import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { getClientIp, requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';
import Devices from '../services/devices_service.js';

const router = createRouter();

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
    const device = await Devices.register(data, {
      clientIp: getClientIp(c),
      userAgent: c.req.header('user-agent') ?? null,
    });
    return c.json({ device }, 201);
  },
);

router.get('/devices/me', requireKnownDevice, async (c) => {
  return c.json({
    device: Devices.forClient(c.get('device'), c.get('deviceContext').clientIp),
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
    /** Can read and print, but not save. */
    readOnly: z.boolean(),
    blocked: z.boolean(),
  })
  .partial()
  .refine((update) => Object.keys(update).length > 0, { message: 'Nothing to change.' });

// Every device with its IP and browser, so admins only.
router.get('/devices', requireKnownDevice, requireAdmin, async (c) => {
  return c.json(await Devices.listForAdmin());
});

// Which devices have the app open right now, and how many pages that aren't a registered device do.
router.get('/devices/connections', requireKnownDevice, requireAdmin, async (c) => {
  return c.json(await Devices.connections());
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

    const device = await Devices.updateSettings(id, body, {
      deviceId: c.get('deviceId'),
      device: c.get('device'),
    });
    if (!device) throw new HttpError(404, 'No such device.');
    return c.json(device);
  },
);

export default router;
