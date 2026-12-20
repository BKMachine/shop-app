import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import Reports from '../../../database/lib/report/report_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const EmailSchema = z.strictObject({
  to: z.boolean(),
  cc: z.boolean(),
});

const JobReportSchema = z.strictObject({
  daily: z.boolean(),
  weekly: z.boolean(),
});

const ReportFieldsSchema = z.strictObject({
  email: z.string().trim().email(),
  tooling: EmailSchema,
  jobs: JobReportSchema,
});

const CreateReportRequest = z.strictObject({
  report: ReportFieldsSchema,
});

const UpdateReportRequest = z.strictObject({
  report: ReportFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/reports', async (c) => {
  const data = await Reports.list();
  return c.json(data);
});

router.post(
  '/reports',
  requireKnownDevice,
  zValidator(
    'json',
    CreateReportRequest,
    invalid('Invalid report data provided.', 'Invalid report data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Reports.create(data.report, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/reports',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateReportRequest,
    invalid('Invalid report data provided.', 'Invalid report data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    await Reports.update(data.report, c.get('deviceId'));
    return sendStatus(c, 204);
  },
);

router.delete('/reports/:id', requireKnownDevice, async (c) => {
  const id = String(c.req.param('id') ?? '');
  if (!id) throw new HttpError(400, 'No report id provided.');

  const removed = await Reports.remove(id, c.get('deviceId'));
  if (!removed) throw new HttpError(404, 'Report recipient not found.');
  return sendStatus(c, 204);
});

export default router;
