import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { createRouter } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';
import Presence from '../services/presence_service.js';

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
    const saved = await Presence.calibrate(id, body.rssiAt1m);
    if (!saved) {
      throw new HttpError(404, 'That device has no ESPresense setting. Name it first.');
    }
    return c.json(saved);
  },
);

export default router;
