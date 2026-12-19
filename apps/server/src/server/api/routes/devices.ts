import { Router } from 'express';
import * as z from 'zod';
import DeviceService from '../../../database/lib/device/device_service.js';
import logger from '../../../logger.js';
import { isPrivateIp } from '../../../utilities/ip.js';
import HttpError from '../../middleware/httpError.js';
import {
  getClientIp,
  narrowKnownDevice,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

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

router.post('/devices/register', async (req, res, next) => {
  const { success, data, error } = RegisterDeviceRequest.safeParse(req.body);
  if (!success) {
    logger.error('Invalid device registration data provided:', error.message);
    return next(new HttpError(400, 'Invalid device registration data provided.'));
  }

  try {
    const existing = await DeviceService.findDeviceById(data.deviceId);
    if (existing) return next(new HttpError(409, 'This device is already registered.'));

    const clientIp = getClientIp(req);
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

    const device = await DeviceService.addDevice({
      deviceId: data.deviceId,
      displayName: data.displayName,
      deviceType: data.deviceType,
      isAdmin: false,
      isLan: false,
      canViewReports: false,
      canReview: false,
      approved: true,
      blocked: false,
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      lastIp: clientIp,
      lastUserAgent: userAgent,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    return res.status(201).json({ device: withLanFlag(device, clientIp) });
  } catch (error) {
    next(error);
  }
});

router.get('/devices/me', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);

  try {
    return res.status(200).json({
      device: withLanFlag(req.device, req.deviceContext.clientIp),
    });
  } catch (error) {
    next(error);
  }
});

export default router;
