import { Router } from 'express';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import ReviewService from '../../../database/lib/review/review_service.js';
import HttpError from '../../middleware/httpError.js';
import {
  type KnownDeviceRequest,
  narrowKnownDevice,
  requireKnownDevice,
  requireReviewer,
} from '../../middleware/knownDevices.js';

/**
 * Who closed a review. The id is the device's database id (req.deviceId), which part audits need,
 * not the device's own deviceId field.
 */
function resolvingDevice(req: KnownDeviceRequest): { deviceId: string; displayName: string } {
  return { deviceId: req.deviceId, displayName: req.device.displayName };
}

/** The review queue: things the app noticed, for an admin or a device flagged to review to approve or dismiss. */
const router: Router = Router();

router.use('/reviews', requireKnownDevice, requireReviewer);

const ListQuery = z.object({ status: z.enum(['open', 'closed']).default('open') });

const ApplyCycleTime = z
  .strictObject({
    minutes: z
      .number()
      .positive()
      .max(24 * 60)
      .optional(),
    partsPerCount: z.number().int().min(1).max(1000).optional(),
  })
  .refine((change) => change.minutes !== undefined || change.partsPerCount !== undefined, {
    message: 'Give the minutes, the parts a count, or both.',
  });

const Dismiss = z.strictObject({ reason: z.enum(['wrong-job', 'one-off']).optional() });

router.get('/reviews', async (req, res, next) => {
  const { success, data } = ListQuery.safeParse(req.query);
  if (!success) return next(new HttpError(400, 'status is open or closed.'));
  try {
    res.status(200).json(await ReviewService.list(data.status));
  } catch (err) {
    next(err);
  }
});

router.get('/reviews/count', async (_req, res, next) => {
  try {
    res.status(200).json({ open: await ReviewService.countOpen() });
  } catch (err) {
    next(err);
  }
});

router.post('/reviews/refresh', async (_req, res, next) => {
  try {
    res.status(200).json(await ReviewService.refreshCycleTimes());
  } catch (err) {
    next(err);
  }
});

router.post('/reviews/:id/apply', async (req, res, next) => {
  narrowKnownDevice(req);
  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid review id.'));
  const { success, data, error } = ApplyCycleTime.safeParse(req.body);
  if (!success) return next(new HttpError(400, error.issues[0]?.message ?? 'Invalid change.'));
  try {
    res.status(200).json(await ReviewService.applyCycleTime(id, data, resolvingDevice(req)));
  } catch (err) {
    next(err);
  }
});

router.post('/reviews/:id/dismiss', async (req, res, next) => {
  narrowKnownDevice(req);
  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid review id.'));
  const { success, data } = Dismiss.safeParse(req.body ?? {});
  if (!success) return next(new HttpError(400, 'reason is wrong-job or one-off.'));
  try {
    res.status(200).json(await ReviewService.dismiss(id, resolvingDevice(req), data.reason));
  } catch (err) {
    next(err);
  }
});

router.post('/reviews/:id/reopen', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid review id.'));
  try {
    res.status(200).json(await ReviewService.reopen(id));
  } catch (err) {
    next(err);
  }
});

export default router;
