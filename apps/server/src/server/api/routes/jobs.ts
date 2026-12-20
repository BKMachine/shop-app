import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import Jobs, {
  JobNotFoundError,
  JobValidationError,
} from '../../../database/lib/job/job_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function coerceJobDate(value: unknown) {
  if (value == null || value === '') return value;
  if (value instanceof Date) return value;
  if (typeof value !== 'string') return value;

  const trimmedValue = value.trim();
  if (!trimmedValue) return undefined;

  if (DATE_ONLY_PATTERN.test(trimmedValue)) {
    return new Date(`${trimmedValue}T12:00:00.000Z`);
  }

  return trimmedValue;
}

const jobDateSchema = z.preprocess(coerceJobDate, z.coerce.date()).nullish();
const productionTaskRunSchema = z.strictObject({
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date().nullish(),
});
const productionTaskSchema = z.strictObject({
  id: z.string().trim().min(1),
  machineId: z.string().trim().min(1),
  machineName: z.string().trim().min(1),
  machineType: z.enum(['lathe', 'mill', 'swiss']),
  op: z.number().int().positive().nullish(),
  operation: z.string().trim().max(200).nullish(),
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date().nullish(),
  runs: z.array(productionTaskRunSchema).optional(),
  partsPerCount: z.number().int().min(1).max(1000).optional(),
});
const shipmentScheduleEntrySchema = z.strictObject({
  shipDate: z.preprocess(coerceJobDate, z.coerce.date()),
  qty: z.coerce.number().int().positive(),
  po: z.string().trim().optional(),
  lineId: z.string().trim().optional(),
});
const shipmentRecordSchema = z.strictObject({
  id: z.string().trim().min(1),
  shippedAt: z.preprocess(coerceJobDate, z.coerce.date()),
  qty: z.coerce.number().int().positive(),
  po: z.string().trim().optional(),
  lineId: z.string().trim().optional(),
});

const JobFieldsSchema = z.strictObject({
  customer: mongoObjectId,
  part: mongoObjectId,
  qty: z.coerce.number().int().positive(),
  actualProductionQty: z.coerce.number().int().nonnegative().nullish(),
  status: z.enum(['open', 'in_process', 'machining_complete', 'closed']),
  dueDate: jobDateSchema,
  startedOn: jobDateSchema,
  completedOn: jobDateSchema,
  materialOrderedOn: jobDateSchema,
  materialOnHandOn: jobDateSchema,
  customerPo: z.string().trim().optional(),
  priority: z.enum(['low', 'normal', 'rush']).optional(),
  notes: z.string().trim().optional(),
  customerName: z.string().trim().optional(),
  partNumber: z.string().trim().optional(),
  partDescription: z.string().trim().optional(),
  partRevision: z.string().trim().optional(),
  shipmentSchedule: z.array(shipmentScheduleEntrySchema).optional(),
  shipmentRecords: z.array(shipmentRecordSchema).optional(),
  productionTasks: z.array(productionTaskSchema).optional(),
});

const CreateJobRequest = z.strictObject({
  job: JobFieldsSchema,
});

const UpdateJobRequest = z.strictObject({
  job: JobFieldsSchema.extend({
    _id: mongoObjectId,
    jobNumber: z.coerce.number().int().positive(),
    __v: z.number().optional(),
  }),
});

function toJobHttpError(error: unknown): HttpError | null {
  if (error instanceof JobValidationError) return new HttpError(400, error.message);
  if (error instanceof JobNotFoundError) return new HttpError(404, error.message);
  return null;
}

router.get('/jobs', async (c) => {
  const data = await Jobs.list({
    search: c.req.query('search'),
    jobNumber: Number(c.req.query('jobNumber')),
    customer: c.req.query('customer'),
    part: c.req.query('part'),
    status:
      c.req.query('status') === 'closed'
        ? 'closed'
        : c.req.query('status') === 'not_closed'
          ? 'not_closed'
          : c.req.query('status') === 'in_process'
            ? 'in_process'
            : c.req.query('status') === 'machining_complete'
              ? 'machining_complete'
              : c.req.query('status') === 'open'
                ? 'open'
                : undefined,
    departments: c.req.query('departments'),
    dueBefore: c.req.query('dueBefore'),
    dueAfter: c.req.query('dueAfter'),
    sort: c.req.query('sort'),
    order: c.req.query('order') === 'desc' ? 'desc' : 'asc',
    limit: Number(c.req.query('limit')),
    offset: Number(c.req.query('offset')),
  });
  return c.json(data);
});

// Every job's part id, by job id (pictures schedule bookings in the audit trail)
router.get('/jobs/part-ids', async (c) => {
  return c.json(await Jobs.listPartIds());
});

const PartsPerCountQuery = z.object({
  part: mongoObjectId,
  op: z.coerce.number().int().positive().optional(),
});

// The parts per cycle the part's latest task for an op was set to, which a new one starts at
router.get(
  '/jobs/parts-per-count',
  zValidator('query', PartsPerCountQuery, invalid('Give the part id, and the op if there is one.')),
  async (c) => {
    const data = c.req.valid('query');
    return c.json({ partsPerCount: await Jobs.lastPartsPerCount(data.part, data.op ?? null) });
  },
);

router.get('/jobs/machine-dashboard', async (c) => {
  const data = await Jobs.listMachineDashboard();
  return c.json(data);
});

router.get('/jobs/history/part/:partId', async (c) => {
  const { partId } = c.req.param();
  if (!isValidId(partId)) throw new HttpError(400, 'Invalid part id');

  const data = await Jobs.listHistoryByPart(partId, {
    sort: c.req.query('sort'),
    order: c.req.query('order') === 'desc' ? 'desc' : 'asc',
    limit: Number(c.req.query('limit')),
    offset: Number(c.req.query('offset')),
  });
  return c.json(data);
});

router.get('/jobs/:id', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid job id');

  const job = await Jobs.findById(id);
  if (!job) throw new HttpError(404, 'Job not found.');
  return c.json(job);
});

router.post(
  '/jobs',
  requireKnownDevice,
  zValidator('json', CreateJobRequest, invalid('Invalid job data.', 'Invalid job data provided:')),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const job = await Jobs.create(data.job, c.get('deviceId'));
      return c.json(job);
    } catch (e) {
      const httpError = toJobHttpError(e);
      if (httpError) throw httpError;
      throw e;
    }
  },
);

router.put(
  '/jobs',
  requireKnownDevice,
  zValidator('json', UpdateJobRequest, invalid('Invalid job data.', 'Invalid job data provided:')),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const job = await Jobs.update(data.job, c.get('deviceId'));
      return c.json(job);
    } catch (e) {
      const httpError = toJobHttpError(e);
      if (httpError) throw httpError;
      throw e;
    }
  },
);

router.delete('/jobs/:id', requireKnownDevice, requireAdmin, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid job id');

  try {
    const removed = await Jobs.remove(id, c.get('deviceId'));
    if (!removed) throw new HttpError(404, 'Job not found.');
    return c.json({ success: true, id });
  } catch (e) {
    const httpError = toJobHttpError(e);
    if (httpError) throw httpError;
    throw e;
  }
});

export default router;
