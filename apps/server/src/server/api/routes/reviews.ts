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
    message: 'Give the minutes, the parts per cycle, or both.',
  });

const Dismiss = z.strictObject({ reason: z.enum(['wrong-job', 'one-off']).optional() });

router.get('/reviews', async (req, res, next) => {
  narrowKnownDevice(req);
  const { success, data } = ListQuery.safeParse(req.query);
  if (!success) return next(new HttpError(400, 'status is open or closed.'));
  try {
    res.status(200).json(await ReviewService.list(data.status, req.device.isAdmin));
  } catch (err) {
    next(err);
  }
});

/** `?departments=` the `_id`s the department filter shows, comma separated; none counts all. */
const CountQuery = z.object({
  departments: z
    .string()
    .max(5000)
    .optional()
    .transform((value) =>
      value === undefined ? undefined : value.split(',').filter((id) => isValidId(id)),
    ),
});

router.get('/reviews/count', async (req, res, next) => {
  narrowKnownDevice(req);
  const { success, data } = CountQuery.safeParse(req.query);
  if (!success) return next(new HttpError(400, 'departments is a list of department ids.'));
  try {
    res.status(200).json(await ReviewService.counts(data.departments, req.device.isAdmin));
  } catch (err) {
    next(err);
  }
});

// Running tasks whose cycle time looks wrong, from the last check
router.get('/reviews/warnings', (_req, res) => {
  res.status(200).json(ReviewService.listWarnings());
});

const WarningPartsPerCount = z.strictObject({
  key: z.string().min(1).max(100),
  partsPerCount: z.number().int().min(1).max(1000),
});

// Sets a warned-about running task's parts per cycle
router.post('/reviews/warnings/parts-a-cycle', async (req, res, next) => {
  narrowKnownDevice(req);
  const { success, data } = WarningPartsPerCount.safeParse(req.body);
  if (!success) return next(new HttpError(400, "Give the warning's key and the parts per cycle."));
  try {
    res
      .status(200)
      .json(
        await ReviewService.setWarningPartsPerCount(
          data.key,
          data.partsPerCount,
          resolvingDevice(req).deviceId,
        ),
      );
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
