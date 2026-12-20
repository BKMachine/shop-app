import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import PresencePlacementService from '../../../database/lib/presence_placement/presence_placement_service.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

/** node:<ESPresense room id> or radar:<presence sensor id>. */
export const PlacementKey = z
  .string()
  .trim()
  .regex(/^(node|radar):[\w.-]{1,64}$/);

/** Feet from the plan's top-left corner. A little outside the walls is fine, e.g. a yard node. */
export const PlacementRequest = z.strictObject({
  x: z.number().min(-50).max(500),
  y: z.number().min(-50).max(500),
});

router.get('/presence/placements', async (c) => {
  return c.json(await PresencePlacementService.list());
});

router.put(
  '/presence/placements/:key',
  requireKnownDevice,
  requireAdmin,
  zValidator('param', z.object({ key: PlacementKey }), invalid('Invalid sensor key.')),
  zValidator('json', PlacementRequest, invalid('Invalid position.')),
  async (c) => {
    const { key } = c.req.valid('param');
    const { x, y } = c.req.valid('json');
    return c.json(await PresencePlacementService.set(key, x, y));
  },
);

router.delete('/presence/placements/:key', requireKnownDevice, requireAdmin, async (c) => {
  const key = PlacementKey.safeParse(c.req.param('key'));
  if (!key.success) throw new HttpError(400, 'Invalid sensor key.');
  const removed = await PresencePlacementService.remove(key.data);
  return sendStatus(c, removed ? 204 : 404);
});

export default router;
