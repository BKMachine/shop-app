import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import { isIsoMaterialCode, MAX_ISO_MATERIAL_VALUE } from '@repo/utilities/materials';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import Tools from '../../../database/lib/tool/tool_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const ToolFieldsSchema = z.strictObject({
  description: z.string().trim(),
  vendor: mongoObjectId.optional(),
  supplier: mongoObjectId.optional(),
  item: z.string().trim().optional(),
  barcode: z.string().trim().optional(),
  barcodes: z.array(z.string().trim()).optional(),
  stock: z.number(),
  stockLastUpdatedAt: z.string().trim().nullable().optional(),
  img: z.string().trim().optional(),
  category: z.enum(['milling', 'turning', 'swiss', 'other']),
  toolType: z.string().trim().optional(),
  coating: z.string().trim().optional(),
  flutes: z.number().optional(),
  autoReorder: z.boolean(),
  reorderQty: z.number(),
  reorderThreshold: z.number(),
  manualOrderQty: z.number().int().min(0).optional(),
  productLink: z.string().trim().optional(),
  techDataLink: z.string().trim().optional(),
  orderLink: z.string().trim().optional(),
  cost: z.number(),
  onOrder: z.boolean(),
  orderedOn: z.string().trim().optional(),
  location: z.string().trim().nullish(),
  position: z.string().trim().optional(),
  cuttingDia: z.number().optional(),
  fluteLength: z.number().optional(),
  isoMaterials: z.number().int().min(0).max(MAX_ISO_MATERIAL_VALUE).optional(),
});

const CreateToolRequest = z.strictObject({
  tool: ToolFieldsSchema,
});

const UpdateToolRequest = z.strictObject({
  tool: ToolFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

/** A repeated query parameter's non-empty values, or undefined when there are none. */
function nonEmpty(values: string[] | undefined): string[] | undefined {
  const kept = values?.filter(Boolean);
  return kept?.length ? kept : undefined;
}

function normalizeToolScanCodes(tool: Pick<ToolFields, 'item' | 'barcode' | 'barcodes'>) {
  return [tool.item, tool.barcode, ...(tool.barcodes ?? [])].filter(
    (scanCode): scanCode is string => typeof scanCode === 'string' && scanCode !== '',
  );
}

async function assertUniqueToolScanCodes(
  tool: Pick<ToolFields, 'item' | 'barcode' | 'barcodes'>,
  currentToolId?: string,
) {
  const scanCodes = normalizeToolScanCodes(tool);
  if (new Set(scanCodes).size !== scanCodes.length) {
    throw new HttpError(400, 'Tool scan codes must be unique.');
  }

  for (const scanCode of scanCodes) {
    const existingTool = await Tools.findByScanCode(scanCode);
    if (!existingTool) continue;
    if (currentToolId && String(existingTool._id) === currentToolId) continue;
    throw new HttpError(400, `Scan code already exists: ${scanCode}`);
  }
}

// Pagination, filtering, and sorting for the tools table. All query parameters are optional.
router.get('/tools', async (c) => {
  const isoMaterial = c.req.query('isoMaterial');
  const data = await Tools.list({
    category: c.req.query('category') as ToolFilterCategory | undefined,
    search: c.req.query('search'),
    hiddenToolTypes: nonEmpty(c.req.queries('hiddenToolTypes')),
    isoMaterial: isIsoMaterialCode(isoMaterial) ? isoMaterial : undefined,
    toolType: c.req.query('toolType'),
    location: c.req.query('location'),
    position: c.req.query('position'),
    cuttingDia: c.req.query('cuttingDia'),
    minFluteLength: c.req.query('minFluteLength'),
    sort: c.req.query('sort'),
    order: c.req.query('order') === 'desc' ? 'desc' : 'asc',
    limit: Number(c.req.query('limit')),
    offset: Number(c.req.query('offset')),
  });
  return c.json(data);
});

// Get distinct tool locations for dropdowns and autocomplete
router.get('/tools/locations', async (c) => {
  const locations = await Tools.getToolLocations();
  return c.json(locations);
});

// Get distinct tool positions for a given location
router.get('/tools/positions', async (c) => {
  const location = c.req.query('location');
  if (!location) throw new HttpError(400, 'location query parameter is required');

  const positions = await Tools.getToolPositions(location);
  return c.json(positions);
});

// Get tools that need ordering: auto reorders at or below threshold, plus manual orders
router.get('/tools/reorders', async (c) => {
  const reorders = await Tools.getReorders();
  return c.json(reorders);
});

// Get tool by id
router.get('/tools/:id', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid tool id');

  const tool = await Tools.findById(id);
  if (!tool) throw new HttpError(404, 'Tool not found.');
  return c.json(tool);
});

// Get tool by scan code (item or barcode)
router.get('/tools/info/:scanCode', async (c) => {
  const { scanCode } = c.req.param();

  const tool = await Tools.findByScanCode(scanCode);
  if (!tool) throw new HttpError(404, 'Tool not found.');
  return c.json(tool);
});

// Create a new tool
router.post(
  '/tools',
  requireKnownDevice,
  zValidator(
    'json',
    CreateToolRequest,
    invalid('Invalid tool data provided.', 'Invalid tool data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    await assertUniqueToolScanCodes(data.tool);
    const doc = await Tools.create(data.tool, c.get('deviceId'));
    return c.json(doc);
  },
);

// Update an existing tool
router.put(
  '/tools',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateToolRequest,
    invalid('Invalid tool data provided.', 'Invalid tool data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    await assertUniqueToolScanCodes(data.tool, data.tool._id);
    const response = await Tools.update(data.tool, c.get('deviceId'));
    return c.json(response);
  },
);

// Decrement a tool by scanning its item or barcode value
router.put(
  '/tools/pick',
  requireKnownDevice,
  zValidator(
    'json',
    z.object({ scanCode: z.string().trim().min(1) }),
    invalid('scanCode is required.'),
  ),
  async (c) => {
    const { scanCode } = c.req.valid('json');

    const { status, tool } = await Tools.pick(scanCode, c.get('deviceId'));
    return c.json(tool, status as ContentfulStatusCode);
  },
);

// Adjust or set stock by a specific amount (positive or negative)
router.put(
  '/tools/stock',
  requireKnownDevice,
  zValidator(
    'json',
    z.object({ id: z.string().trim().min(1), amount: z.number() }),
    invalid('id and amount are required.'),
  ),
  async (c) => {
    const { id, amount } = c.req.valid('json');
    if (!isValidId(id)) throw new HttpError(400, 'Invalid tool id');

    const { status, tool } = await Tools.stock(id, amount, c.get('deviceId'));
    return c.json(tool, status as ContentfulStatusCode);
  },
);

export default router;
