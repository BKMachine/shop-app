import { zValidator } from '@hono/zod-validator';
import type { Context } from 'hono';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import ReviewService from '../../../database/lib/review/review_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { type AppEnv, createRouter } from '../../context.js';
import { knownDevice, requireKnownDevice, requireReviewer } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

/**
 * Who closed a review. The id is the device's database id (the `deviceId` variable), which part
 * audits need, not the device's own deviceId field.
 */
function resolvingDevice(c: Context<AppEnv>): { deviceId: string; displayName: string } {
  const { device, deviceId } = knownDevice(c);
  return { deviceId, displayName: device.displayName };
}

/** The review queue: things the app noticed, for an admin or a device flagged to review to approve or dismiss. */
const router = createRouter();

// /reviews/* covers /reviews itself too.
router.use('/reviews/*', requireKnownDevice, requireReviewer);

const reviewIdParam = zValidator(
  'param',
  z.object({ id: mongoObjectId }),
  invalid('Invalid review id.'),
);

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

router.get(
  '/reviews',
  zValidator('query', ListQuery, invalid('status is open or closed.')),
  async (c) => {
    const data = c.req.valid('query');
    return c.json(await ReviewService.list(data.status, knownDevice(c).device.isAdmin));
  },
);

/** `?departments=` the `_id`s the department filter shows, comma separated; none counts all. */
const CountQuery = z.object({
  departments: z
    .string()
    .trim()
    .max(5000)
    .optional()
    .transform((value) =>
      value === undefined ? undefined : value.split(',').filter((id) => isValidId(id)),
    ),
});

router.get(
  '/reviews/count',
  zValidator('query', CountQuery, invalid('departments is a list of department ids.')),
  async (c) => {
    const data = c.req.valid('query');
    return c.json(await ReviewService.counts(data.departments, knownDevice(c).device.isAdmin));
  },
);

// Running tasks whose cycle time looks wrong, from the last check
router.get('/reviews/warnings', (c) => {
  return c.json(ReviewService.listWarnings());
});

const WarningPartsPerCount = z.strictObject({
  key: z.string().trim().min(1).max(100),
  partsPerCount: z.number().int().min(1).max(1000),
});

// Sets a warned-about running task's parts per cycle
router.post(
  '/reviews/warnings/parts-a-cycle',
  zValidator(
    'json',
    WarningPartsPerCount,
    invalid("Give the warning's key and the parts per cycle."),
  ),
  async (c) => {
    const data = c.req.valid('json');
    return c.json(
      await ReviewService.setWarningPartsPerCount(
        data.key,
        data.partsPerCount,
        resolvingDevice(c).deviceId,
      ),
    );
  },
);

router.post('/reviews/refresh', async (c) => {
  return c.json(await ReviewService.refreshCycleTimes());
});

router.post(
  '/reviews/:id/apply',
  reviewIdParam,
  zValidator(
    'json',
    ApplyCycleTime,
    invalid((error) => error.issues[0]?.message ?? 'Invalid change.'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await ReviewService.applyCycleTime(id, data, resolvingDevice(c)));
  },
);

router.post(
  '/reviews/:id/dismiss',
  reviewIdParam,
  zValidator('json', Dismiss, invalid('reason is wrong-job or one-off.')),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await ReviewService.dismiss(id, resolvingDevice(c), data.reason));
  },
);

router.post('/reviews/:id/reopen', reviewIdParam, async (c) => {
  const { id } = c.req.valid('param');
  return c.json(await ReviewService.reopen(id));
});

export default router;
