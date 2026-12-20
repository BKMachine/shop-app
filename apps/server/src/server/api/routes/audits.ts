import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import * as z from 'zod';
import Audit from '../../../database/lib/audit/audit_service.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const required = z.string().trim().min(1);
const DateRange = z.object({ from: required, to: required });
const RecordDateRange = DateRange.extend({ id: required });
const RecordId = z.object({
  id: z
    .string()
    .trim()
    .refine((id) => Types.ObjectId.isValid(id)),
});
const ActivityFeedRequest = z.object({
  every: z.boolean().optional(),
  kind: z.string().trim().optional(),
  deviceId: z.string().trim().optional(),
  search: z.string().trim().optional(),
  limit: z.number().optional(),
  offset: z.number().optional(),
});

const dateRange = zValidator('json', DateRange, invalid('from and to are required.'));
const recordDateRange = zValidator(
  'json',
  RecordDateRange,
  invalid('id, from, and to are required.'),
);
const ACTIVITY_KINDS: readonly string[] = [
  'tools',
  'parts',
  'jobs',
  'schedule',
] satisfies ActivityKind[];

router.post('/audits/tools', dateRange, async (c) => {
  const { from, to } = c.req.valid('json');
  const audits = await Audit.getAllToolAudits(from, to);
  return c.json(audits);
});

// Tool stock taken out and put back by shop day, for the Tooling report. from and to are shop days
// (YYYY-MM-DD), both included.
const SHOP_TIME_ZONE = 'America/Denver';
// A stock change this large is a data-entry mistake, such as a barcode scanned into the field.
const TOOL_USE_MAX_CHANGE = 10_000;

router.get('/audits/tools/use', async (c) => {
  const day = (value: string | undefined) =>
    value === undefined ? null : DateTime.fromISO(value, { zone: SHOP_TIME_ZONE });
  const from = day(c.req.query('from'));
  const to = day(c.req.query('to'));
  if (!from?.isValid || !to?.isValid || from > to)
    throw new HttpError(400, 'from and to must be dates, from no later than to.');

  const rows = await Audit.getToolUseByDay({
    from: from.startOf('day').toJSDate(),
    to: to.endOf('day').toJSDate(),
    timeZone: SHOP_TIME_ZONE,
    maxChange: TOOL_USE_MAX_CHANGE,
  });
  return c.json(rows);
});

router.post('/audits/tools/stock', recordDateRange, async (c) => {
  const { id, from, to } = c.req.valid('json');
  const audits = await Audit.getToolAudits(id, from, to);
  return c.json(audits);
});

router.post(
  '/audits/tools/cost-range',
  zValidator('json', RecordId, invalid('A valid id is required.')),
  async (c) => {
    const { id } = c.req.valid('json');

    const range = await Audit.getToolCostRange(id);
    return c.json(range);
  },
);

router.post('/audits/parts', dateRange, async (c) => {
  const { from, to } = c.req.valid('json');
  const audits = await Audit.getAllPartAudits(from, to);
  return c.json(audits);
});

router.post('/audits/jobs', dateRange, async (c) => {
  const { from, to } = c.req.valid('json');
  const audits = await Audit.getAllJobAudits(from, to);
  return c.json(audits);
});

router.post('/audits/parts/stock', recordDateRange, async (c) => {
  const { id, from, to } = c.req.valid('json');
  const audits = await Audit.getPartAudits(id, from, to);
  return c.json(audits);
});

router.post('/audits/materials/cost', recordDateRange, async (c) => {
  const { id, from, to } = c.req.valid('json');
  const audits = await Audit.getMaterialAudits(id, from, to);
  return c.json(audits);
});

// The Activity feed. Every device sees the shop's activity; only an admin may ask for every change.
// The admin check comes before the kind check, so kind is checked here rather than in the schema.
router.post(
  '/audits/feed',
  requireKnownDevice,
  zValidator('json', ActivityFeedRequest, invalid('Invalid activity feed query.')),
  async (c) => {
    const { every, kind, deviceId, search, limit, offset } = c.req.valid('json');
    if (every && !c.get('device').isAdmin) {
      throw new HttpError(403, 'Forbidden: only an admin can see every change.');
    }
    const feedKind = kind ? activityKind(kind) : undefined;

    const safeLimit = clampLimit(limit, 20, 100);
    const safeOffset = clampOffset(offset);
    const auditPage = await Audit.getActivityFeed({
      every: Boolean(every),
      kind: feedKind,
      deviceId,
      search: search?.slice(0, 100),
      limit: safeLimit,
      offset: safeOffset,
    });
    return c.json(auditPage);
  },
);

function activityKind(kind: string): ActivityKind {
  if (!ACTIVITY_KINDS.includes(kind)) throw new HttpError(400, 'Unknown kind.');
  return kind as ActivityKind;
}

export default router;
