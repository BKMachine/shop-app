import { Router } from 'express';
import { DateTime } from 'luxon';
import { Types } from 'mongoose';
import Audit from '../../../database/lib/audit/audit_service.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireKnownDevice,
} from '../../middleware/knownDevices.js';

const router: Router = Router();

router.post('/audits/tools', async (req, res, next) => {
  const { from, to }: { from?: string; to?: string } = req.body;
  if (!from || !to) return next(new HttpError(400, 'from and to are required.'));
  try {
    const audits = await Audit.getAllToolAudits(from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

// Tool stock taken out and put back by shop day, for the Tooling report. from and to are shop days
// (YYYY-MM-DD), both included.
const SHOP_TIME_ZONE = 'America/Denver';
// A stock change this large is a data-entry mistake, such as a barcode scanned into the field.
const TOOL_USE_MAX_CHANGE = 10_000;

router.get('/audits/tools/use', async (req, res, next) => {
  const day = (value: unknown) =>
    typeof value === 'string' ? DateTime.fromISO(value, { zone: SHOP_TIME_ZONE }) : null;
  const from = day(req.query.from);
  const to = day(req.query.to);
  if (!from?.isValid || !to?.isValid || from > to)
    return next(new HttpError(400, 'from and to must be dates, from no later than to.'));

  try {
    const rows = await Audit.getToolUseByDay({
      from: from.startOf('day').toJSDate(),
      to: to.endOf('day').toJSDate(),
      timeZone: SHOP_TIME_ZONE,
      maxChange: TOOL_USE_MAX_CHANGE,
    });
    res.status(200).json(rows);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/tools/stock', async (req, res, next) => {
  const { id, from, to }: { id?: string; from?: string; to?: string } = req.body;
  if (!id || !from || !to) return next(new HttpError(400, 'id, from, and to are required.'));

  try {
    const audits = await Audit.getToolAudits(id, from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/tools/cost-range', async (req, res, next) => {
  const { id }: { id?: string } = req.body;
  if (!id || !Types.ObjectId.isValid(id))
    return next(new HttpError(400, 'A valid id is required.'));

  try {
    const range = await Audit.getToolCostRange(id);
    res.status(200).json(range);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/parts', async (req, res, next) => {
  const { from, to }: { from?: string; to?: string } = req.body;
  if (!from || !to) return next(new HttpError(400, 'from and to are required.'));

  try {
    const audits = await Audit.getAllPartAudits(from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/jobs', async (req, res, next) => {
  const { from, to }: { from?: string; to?: string } = req.body;
  if (!from || !to) return next(new HttpError(400, 'from and to are required.'));

  try {
    const audits = await Audit.getAllJobAudits(from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/parts/stock', async (req, res, next) => {
  const { id, from, to }: { id?: string; from?: string; to?: string } = req.body;
  if (!id || !from || !to) return next(new HttpError(400, 'id, from, and to are required.'));

  try {
    const audits = await Audit.getPartAudits(id, from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

router.post('/audits/materials/cost', async (req, res, next) => {
  const { id, from, to }: { id?: string; from?: string; to?: string } = req.body;
  if (!id || !from || !to) return next(new HttpError(400, 'id, from, and to are required.'));

  try {
    const audits = await Audit.getMaterialAudits(id, from, to);
    res.status(200).json(audits);
  } catch (e) {
    next(e);
  }
});

// The Activity feed. Every device sees the shop's activity; only an admin may ask for every change.
router.post('/audits/feed', requireKnownDevice, async (req, res, next) => {
  narrowKnownDevice(req);
  const { every, kind, deviceId, search, limit, offset }: ActivityFeedQuery = req.body ?? {};
  if (every && !req.device.isAdmin) {
    return next(new HttpError(403, 'Forbidden: only an admin can see every change.'));
  }
  if (kind && !['tools', 'parts', 'jobs', 'schedule'].includes(kind)) {
    return next(new HttpError(400, 'Unknown kind.'));
  }

  try {
    const safeLimit = clampLimit(limit, 20, 100);
    const safeOffset = clampOffset(offset);
    const auditPage = await Audit.getActivityFeed({
      every: Boolean(every),
      kind,
      deviceId: typeof deviceId === 'string' ? deviceId : undefined,
      search: typeof search === 'string' ? search.slice(0, 100) : undefined,
      limit: safeLimit,
      offset: safeOffset,
    });
    res.status(200).json(auditPage);
  } catch (e) {
    next(e);
  }
});

export default router;
