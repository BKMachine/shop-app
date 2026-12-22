import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import { createRouter, getRequestOrigin } from '../../context.js';
import { requireKnownDevice, requireKnownDeviceToPrint } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';
import Print from '../services/print_service.js';

const router = createRouter();

/** A PDF shown inline in the browser under `filename`. */
function sendPdf(pdf: Buffer, filename: string): Response {
  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${filename}"`,
    },
  });
}

const labelText = z.string().trim().min(1);

const PrintLocationRequest = z.object({ loc: labelText, pos: labelText });

const PrintItemRequest = z.object({
  identifier: labelText,
  description: labelText,
  entity: labelText,
  loc: labelText,
  pos: labelText,
  qrText: labelText,
  imageUrl: z.string().trim().optional(),
});

router.post(
  '/print/location',
  requireKnownDeviceToPrint,
  zValidator('json', PrintLocationRequest, invalid('loc and pos are required.')),
  async (c) => {
    const { loc, pos } = c.req.valid('json');
    const pdf = await Print.printLocationLabel({ loc, pos });
    return sendPdf(pdf, 'location-label-preview.pdf');
  },
);

router.post(
  '/print/item',
  requireKnownDeviceToPrint,
  zValidator(
    'json',
    PrintItemRequest,
    invalid('identifier, description, entity, loc, pos, and qrText are required.'),
  ),
  async (c) => {
    const { identifier, description, entity, loc, pos, imageUrl, qrText } = c.req.valid('json');
    const pdf = await Print.printItemLabel(
      { identifier, description, entity, loc, pos, qrText, imageUrl },
      getRequestOrigin(c),
    );
    return sendPdf(pdf, 'part-position-label-preview.pdf');
  },
);

router.get('/print/jobs/:id/traveler', requireKnownDevice, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid job id');

  const traveler = await Print.buildJobTraveler(id, getRequestOrigin(c));
  if (!traveler) throw new HttpError(404, 'Job not found.');
  return sendPdf(traveler.pdf, `job-${traveler.jobNumber}-traveler.pdf`);
});

export default router;
