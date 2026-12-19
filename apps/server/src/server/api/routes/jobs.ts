import { Router } from 'express';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import Jobs, {
  JobNotFoundError,
  JobValidationError,
} from '../../../database/lib/job/job_service.js';
import logger from '../../../logger.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { normalizeQueryValue } from '../../../utilities/normalizeQueryValue.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireAdmin,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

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
  po: z.string().optional(),
  lineId: z.string().optional(),
});
const shipmentRecordSchema = z.strictObject({
  id: z.string().trim().min(1),
  shippedAt: z.preprocess(coerceJobDate, z.coerce.date()),
  qty: z.coerce.number().int().positive(),
  po: z.string().optional(),
  lineId: z.string().optional(),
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
  customerPo: z.string().optional(),
  priority: z.enum(['low', 'normal', 'rush']).optional(),
  notes: z.string().optional(),
  customerName: z.string().optional(),
  partNumber: z.string().optional(),
  partDescription: z.string().optional(),
  partRevision: z.string().optional(),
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

router.get('/jobs', async (req, res, next) => {
  try {
    const data = await Jobs.list({
      search: normalizeQueryValue(req.query.search),
      jobNumber: Number(normalizeQueryValue(req.query.jobNumber)),
      customer: normalizeQueryValue(req.query.customer),
      part: normalizeQueryValue(req.query.part),
      status:
        normalizeQueryValue(req.query.status) === 'closed'
          ? 'closed'
          : normalizeQueryValue(req.query.status) === 'not_closed'
            ? 'not_closed'
            : normalizeQueryValue(req.query.status) === 'in_process'
              ? 'in_process'
              : normalizeQueryValue(req.query.status) === 'machining_complete'
                ? 'machining_complete'
                : normalizeQueryValue(req.query.status) === 'open'
                  ? 'open'
                  : undefined,
      departments: normalizeQueryValue(req.query.departments),
      dueBefore: normalizeQueryValue(req.query.dueBefore),
      dueAfter: normalizeQueryValue(req.query.dueAfter),
      sort: normalizeQueryValue(req.query.sort),
      order: normalizeQueryValue(req.query.order) === 'desc' ? 'desc' : 'asc',
      limit: Number(normalizeQueryValue(req.query.limit)),
      offset: Number(normalizeQueryValue(req.query.offset)),
    });
    res.status(200).json(data);
  } catch (e) {
    next(e);
  }
});

// Every job's part id, by job id (pictures schedule bookings in the audit trail)
router.get('/jobs/part-ids', async (_req, res, next) => {
  try {
    res.status(200).json(await Jobs.listPartIds());
  } catch (e) {
    next(e);
  }
});

const PartsPerCountQuery = z.object({
  part: mongoObjectId,
  op: z.coerce.number().int().positive().optional(),
});

// The parts per cycle the part's latest task for an op was set to, which a new one starts at
router.get('/jobs/parts-per-count', async (req, res, next) => {
  const { success, data } = PartsPerCountQuery.safeParse(req.query);
  if (!success) return next(new HttpError(400, 'Give the part id, and the op if there is one.'));
  try {
    res
      .status(200)
      .json({ partsPerCount: await Jobs.lastPartsPerCount(data.part, data.op ?? null) });
  } catch (e) {
    next(e);
  }
});

router.get('/jobs/machine-dashboard', async (_req, res, next) => {
  try {
    const data = await Jobs.listMachineDashboard();
    res.status(200).json(data);
  } catch (e) {
    next(e);
  }
});

router.get('/jobs/history/part/:partId', async (req, res, next) => {
  const { partId } = req.params;
  if (!isValidId(partId)) return next(new HttpError(400, 'Invalid part id'));

  try {
    const data = await Jobs.listHistoryByPart(partId, {
      sort: normalizeQueryValue(req.query.sort),
      order: normalizeQueryValue(req.query.order) === 'desc' ? 'desc' : 'asc',
      limit: Number(normalizeQueryValue(req.query.limit)),
      offset: Number(normalizeQueryValue(req.query.offset)),
    });
    res.status(200).json(data);
  } catch (e) {
    next(e);
  }
});

router.get('/jobs/:id', async (req, res, next) => {
  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid job id'));

  try {
    const job = await Jobs.findById(id);
    if (!job) return next(new HttpError(404, 'Job not found.'));
    res.status(200).json(job);
  } catch (e) {
    next(e);
  }
});

router.post('/jobs', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);
  const { success, data, error } = CreateJobRequest.safeParse(req.body);
  if (!success) {
    logger.error('Invalid job data provided:', error.message);
    return next(new HttpError(400, 'Invalid job data.'));
  }

  try {
    const job = await Jobs.create(data.job, req.deviceId);
    res.status(200).json(job);
  } catch (e) {
    const httpError = toJobHttpError(e);
    if (httpError) return next(httpError);
    next(e);
  }
});

router.put('/jobs', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);
  const { success, data, error } = UpdateJobRequest.safeParse(req.body);
  if (!success) {
    logger.error('Invalid job data provided:', error.message);
    return next(new HttpError(400, 'Invalid job data.'));
  }

  try {
    const job = await Jobs.update(data.job, req.deviceId);
    res.status(200).json(job);
  } catch (e) {
    const httpError = toJobHttpError(e);
    if (httpError) return next(httpError);
    next(e);
  }
});

router.delete('/jobs/:id', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);

  const { id } = req.params;
  if (!isValidId(id)) return next(new HttpError(400, 'Invalid job id'));

  try {
    const removed = await Jobs.remove(id, req.deviceId);
    if (!removed) return next(new HttpError(404, 'Job not found.'));
    res.status(200).json({ success: true, id });
  } catch (e) {
    const httpError = toJobHttpError(e);
    if (httpError) return next(httpError);
    next(e);
  }
});

export default router;
