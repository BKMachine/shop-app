import { HttpError } from '@repo/utilities/errors';
import { Hono } from 'hono';
import LabelPdfService from '../../../services/label_service/index.js';
import type { AppEnv } from '../../request.js';

const router = new Hono<AppEnv>({ strict: false });

function sendPdf(pdf: Uint8Array): Response {
  return new Response(pdf as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: { 'Content-Type': 'application/pdf' },
  });
}

router.post('/location', async (c) => {
  const { loc, pos } = c.get('body') as PrintLocationBody;
  if (!loc || !pos) throw new HttpError(400, 'loc and pos are required.');

  return sendPdf(await LabelPdfService.buildLocationLabel({ loc, pos }));
});

router.post('/item', async (c) => {
  const {
    identifier,
    description,
    entity,
    loc,
    pos,
    qrText,
    imageUrl,
    labelOffsetX,
    labelOffsetY,
  } = c.get('body') as PrintItemBody;
  if (!identifier || !description || !entity || !loc || !pos || !qrText) {
    throw new HttpError(400, 'identifier, description, entity, loc, pos, and qrText are required.');
  }

  return sendPdf(
    await LabelPdfService.buildItemLabel({
      identifier,
      description,
      entity,
      loc,
      pos,
      qrText,
      imageUrl,
      labelOffsetX,
      labelOffsetY,
    }),
  );
});

function trimmedStringOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeLabelValueRows(rows: unknown): PrintJobTravelerRow[] {
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => ({
      label: trimmedStringOrEmpty((row as Partial<PrintJobTravelerRow>)?.label),
      value: trimmedStringOrEmpty((row as Partial<PrintJobTravelerRow>)?.value),
    }))
    .filter((row) => row.label && row.value);
}

router.post('/job-traveler', async (c) => {
  const body = c.get('body') as PrintJobTravelerBody;

  if (!Number.isFinite(body?.jobNumber) || body.jobNumber < 1) {
    throw new HttpError(400, 'A valid job number is required.');
  }

  if (!Array.isArray(body?.jobDetails) || !body.jobDetails.length) {
    throw new HttpError(400, 'At least one job detail row is required.');
  }

  return sendPdf(
    await LabelPdfService.buildJobTravelerPdf({
      jobNumber: body.jobNumber,
      barcodeText: trimmedStringOrEmpty(body.barcodeText),
      partImageUrl: typeof body.partImageUrl === 'string' ? body.partImageUrl.trim() : undefined,
      jobDetails: sanitizeLabelValueRows(body.jobDetails),
      partDetails: sanitizeLabelValueRows(body.partDetails),
      shipmentPlan: Array.isArray(body.shipmentPlan)
        ? body.shipmentPlan
            .map((shipment) => ({
              shipDate: typeof shipment?.shipDate === 'string' ? shipment.shipDate.trim() : '',
              qty: typeof shipment?.qty === 'string' ? shipment.qty.trim() : '',
              po: typeof shipment?.po === 'string' ? shipment.po.trim() : '',
            }))
            .filter((shipment) => shipment.shipDate && shipment.qty)
        : undefined,
      routing: Array.isArray(body.routing)
        ? body.routing
            .map((operation) => ({
              op: trimmedStringOrEmpty(operation?.op),
              operation: trimmedStringOrEmpty(operation?.operation),
              department: trimmedStringOrEmpty(operation?.department),
            }))
            .filter((operation) => operation.op)
        : undefined,
      operatorNotes: typeof body.operatorNotes === 'string' ? body.operatorNotes.trim() : undefined,
    }),
  );
});

export default router;
