import { Router } from 'express';
import * as z from 'zod';
import logger from '../../../logger.js';
import { calibrateDevice } from '../../../services/espresense_settings.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireAdmin,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

/** An ESPresense device id, e.g. phone:dave or iBeacon:<uuid>-<major>-<minor>. */
const DeviceId = z.string().regex(/^[\w:.-]{1,100}$/);

/**
 * The signal every node should expect from the device at 1 m, dBm, worked out on the shop map by
 * holding it a known distance from a node. Null goes back to the node's default.
 */
export const CalibrationRequest = z.strictObject({
  rssiAt1m: z.number().int().min(-110).max(-20).nullable(),
});

router.put(
  '/presence/devices/:id/calibration',
  requireKnownDevice,
  requireAdmin,
  async (req, res, next) => {
    narrowKnownDevice(req);
    const id = DeviceId.safeParse(req.params.id);
    const body = CalibrationRequest.safeParse(req.body);
    if (!id.success) return next(new HttpError(400, 'Invalid device id.'));
    if (!body.success) return next(new HttpError(400, 'Invalid calibration.'));
    const url = process.env.MQTT_URL;
    if (!url) return next(new HttpError(503, 'No MQTT broker set (MQTT_URL).', { expose: true }));
    try {
      const saved = await calibrateDevice(url, id.data, body.data.rssiAt1m);
      if (!saved) {
        return next(new HttpError(404, 'That device has no ESPresense setting. Name it first.'));
      }
      logger.info(`Presence: ${id.data} rssi@1m set to ${body.data.rssiAt1m ?? 'default'}`);
      res.status(200).json(saved);
    } catch (e) {
      next(e);
    }
  },
);

export default router;
