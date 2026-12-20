import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import { materialPieceForms } from '@repo/utilities/materials';
import * as z from 'zod';
import Materials from '../../../database/lib/material/material_service.js';
import { buildHighlightedPdf } from '../../../services/pdfs/pdf_highlight_service.js';
import pdfParserService from '../../../services/pdfs/pdf_parser_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';
import { invalid } from '../../validation.js';

const router = createRouter();
const uploadPdf = singleFile('pdf', {
  maxFileBytes: 50 * MB,
  tooLargeMessage: 'PDF upload too large',
});

const MaterialFieldsSchema = z.strictObject({
  description: z.string().trim(),
  kind: z.enum(['stock', 'piece']),
  type: z.enum(['Round', 'Flat']).nullable(),
  form: z.enum(materialPieceForms).nullable(),
  name: z.string().trim().max(60).nullable(),
  isMetric: z.boolean(),
  height: z.number().nullable(),
  width: z.number().nullable(),
  diameter: z.number().nullable(),
  wallThickness: z.number().nullable(),
  length: z.number().nullable(),
  materialType: z.string().trim(),
  supplier: mongoObjectId.nullable(),
  costPerFoot: z.number().nullable(),
  costPerPiece: z.number().nullable(),
});

function refineMaterialKind(material: z.infer<typeof MaterialFieldsSchema>, ctx: z.RefinementCtx) {
  if (material.kind === 'piece') {
    if (!material.form) ctx.addIssue({ code: 'custom', path: ['form'], message: 'Required' });
    return;
  }
  if (!material.type) ctx.addIssue({ code: 'custom', path: ['type'], message: 'Required' });
  if (!material.supplier) ctx.addIssue({ code: 'custom', path: ['supplier'], message: 'Required' });
}

const CreateMaterialRequest = z.strictObject({
  material: MaterialFieldsSchema.superRefine(refineMaterialKind),
});

const UpdateMaterialRequest = z.strictObject({
  material: MaterialFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }).superRefine(refineMaterialKind),
});

const MaterialApplyUpdateRequest = z.strictObject({
  updates: z.array(
    z.strictObject({
      materialId: mongoObjectId,
      costPerFoot: z.number(),
    }),
  ),
});

router.get('/materials', async (c) => {
  const data = await Materials.list();
  return c.json(data);
});

router.post(
  '/materials',
  requireKnownDevice,
  zValidator(
    'json',
    CreateMaterialRequest,
    invalid('Invalid material data.', 'Invalid material data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Materials.create(data.material, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/materials',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateMaterialRequest,
    invalid('Invalid material data.', 'Invalid material data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const response = await Materials.update(data.material, c.get('deviceId'));
    if (!response) throw new HttpError(404, 'Material not found.');
    return c.json(response);
  },
);

router.post('/materials/parse-pdf', uploadPdf, async (c) => {
  const { file } = c.get('upload');
  if (!file) throw new HttpError(400, 'No PDF file uploaded.');
  if (file.mimetype !== 'application/pdf') throw new HttpError(400, 'Uploaded file must be a PDF.');

  const { parsedResults, previewResults } = await pdfParserService(file.buffer);
  const highlightedPdfBuffer = await buildHighlightedPdf(file.buffer, parsedResults);
  const response: ParsePdfResponse = {
    previews: previewResults,
    highlightedPdf: highlightedPdfBuffer ? highlightedPdfBuffer.toString('base64') : null,
  };
  return c.json(response);
});

router.post(
  '/materials/parse-pdf/apply',
  requireKnownDevice,
  zValidator(
    'json',
    MaterialApplyUpdateRequest,
    invalid('Invalid updates data.', 'Invalid updates data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const updated = await Promise.all(
      data.updates.map(async ({ materialId, costPerFoot }) => {
        return await Materials.updateCostPerFoot(materialId, costPerFoot, c.get('deviceId'));
      }),
    );

    return c.json(updated.filter(Boolean));
  },
);

export default router;
