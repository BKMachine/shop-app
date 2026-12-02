import { Router } from 'express';
import { Types } from 'mongoose';
import Audit from '../../../database/lib/audit/audit_service.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';
import HttpError from '../../middleware/httpError.js';
import {
  narrowKnownDevice,
  requireAdmin,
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

router.post('/audits', requireKnownDevice, requireAdmin, async (req, res, next) => {
  narrowKnownDevice(req);
  const { types, limit, offset }: { types?: Audit['type'][]; limit?: number; offset?: number } =
    req.body;

  try {
    const safeLimit = clampLimit(limit, 20, 100);
    const safeOffset = clampOffset(offset);
    const auditPage = await Audit.getAllAudits(types, safeLimit, safeOffset);
    res.status(200).json(auditPage);
  } catch (e) {
    next(e);
  }
});

export default router;
