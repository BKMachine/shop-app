import { Router } from 'express';
import * as z from 'zod';
import PresencePlacementService from '../../../database/lib/presence_placement/presence_placement_service.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireAdmin,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

/** node:<ESPresense room id> or radar:<presence sensor id>. */
export const PlacementKey = z.string().regex(/^(node|radar):[\w.-]{1,64}$/);

/** Feet from the plan's top-left corner. A little outside the walls is fine, e.g. a yard node. */
export const PlacementRequest = z.strictObject({
  x: z.number().min(-50).max(500),
  y: z.number().min(-50).max(500),
});

router.get('/presence/placements', async (_req, res, next) => {
  try {
    res.status(200).json(await PresencePlacementService.list());
  } catch (e) {
    next(e);
  }
});

router.put(
  '/presence/placements/:key',
  requireKnownDevice,
  requireAdmin,
  async (req, res, next) => {
    narrowKnownDevice(req);
    const key = PlacementKey.safeParse(req.params.key);
    const body = PlacementRequest.safeParse(req.body);
    if (!key.success) return next(new HttpError(400, 'Invalid sensor key.'));
    if (!body.success) return next(new HttpError(400, 'Invalid position.'));
    try {
      res.status(200).json(await PresencePlacementService.set(key.data, body.data.x, body.data.y));
    } catch (e) {
      next(e);
    }
  },
);

router.delete(
  '/presence/placements/:key',
  requireKnownDevice,
  requireAdmin,
  async (req, res, next) => {
    narrowKnownDevice(req);
    const key = PlacementKey.safeParse(req.params.key);
    if (!key.success) return next(new HttpError(400, 'Invalid sensor key.'));
    try {
      const removed = await PresencePlacementService.remove(key.data);
      res.sendStatus(removed ? 204 : 404);
    } catch (e) {
      next(e);
    }
  },
);

export default router;
