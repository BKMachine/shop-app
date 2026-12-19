import { Router } from 'express';
import * as z from 'zod';
import DeviceService from '../../../database/lib/device/device_service.js';
import ReviewService from '../../../database/lib/review/review_service.js';
import logger from '../../../logger.js';
import { isPrivateIp } from '../../../utilities/ip.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import HttpError from '../../middleware/httpError.js';
import {
  getClientIp,
  narrowKnownDevice,
  requireAdmin,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';
import { emitDeviceChanged } from '../../sockets.js';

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
router.get('/devices', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  try {
    const devices = await DeviceService.listDevices();
    res.status(200).json(devices.map(forAdmin));
  } catch (error) {
    next(error);
  }
});

router.patch('/devices/:id', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  const id = mongoObjectId.safeParse(req.params.id);
  const body = DeviceSettingsRequest.safeParse(req.body);
  if (!id.success) return next(new HttpError(400, 'Invalid device id.'));
  if (!body.success) return next(new HttpError(400, 'Invalid device settings.'));

  try {
    if (body.data.blocked) {
      if (id.data === req.deviceId)
        return next(new HttpError(400, 'A device cannot block itself.'));
      const target = await DeviceService.findDeviceByDbId(id.data);
      if (target?.isAdmin) return next(new HttpError(400, 'An admin device cannot be blocked.'));
    }

    const device = await DeviceService.updateDeviceSettings(id.data, body.data);
    if (!device) return next(new HttpError(404, 'No such device.'));
    logger.info(
      `Device ${device.displayName} (${id.data}) changed by ${req.device.displayName}: ` +
        JSON.stringify(body.data),
    );
    // Approving lets it in; blocking one still waiting turns it away. Either answers its review.
    if (body.data.approved || (body.data.blocked && !device.approved)) {
      await ReviewService.closeDeviceReview(
        id.data,
        Boolean(body.data.approved),
        { deviceId: req.deviceId, displayName: req.device.displayName },
        device.displayName,
      );
    }
    emitDeviceChanged(device.deviceId);
    res.status(200).json(forAdmin(device));
  } catch (error) {
    next(error);
  }
});

export default router;
