import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import logger from '../../../logger.js';
import { calibrateDevice } from '../../../services/espresense_settings.js';
import { createRouter } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

/** An ESPresense device id, e.g. phone:dave or iBeacon:<uuid>-<major>-<minor>. */
const DeviceId = z
  .string()
  .trim()
  .regex(/^[\w:.-]{1,100}$/);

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
  zValidator('param', z.object({ id: DeviceId }), invalid('Invalid device id.')),
  zValidator('json', CalibrationRequest, invalid('Invalid calibration.')),
  async (c) => {
    const { id } = c.req.valid('param');
    const body = c.req.valid('json');
    const url = process.env.MQTT_URL;
    if (!url) throw new HttpError(503, 'No MQTT broker set (MQTT_URL).', { expose: true });
    const saved = await calibrateDevice(url, id, body.rssiAt1m);
    if (!saved) {
      throw new HttpError(404, 'That device has no ESPresense setting. Name it first.');
    }
    logger.info(`Presence: ${id} rssi@1m set to ${body.rssiAt1m ?? 'default'}`);
    return c.json(saved);
  },
);

export default router;
