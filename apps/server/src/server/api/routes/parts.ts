import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import { ROUTING_OTHER_DEPARTMENT } from '@repo/utilities/parts';
import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import Parts from '../../../database/lib/part/part_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { type AppEnv, createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const PartRoutingOperationSchema = z.strictObject({
  /** Missing on a new op; the server assigns one. */
  _id: mongoObjectId.optional(),
  op: z.number().int().nonnegative(),
  operation: z.string().trim(),
  department: z.union([mongoObjectId, z.literal(ROUTING_OTHER_DEPARTMENT)]).nullable(),
  time: z.number().nonnegative(),
  noCycleTime: z.boolean().optional(),
  partsPerCount: z.number().int().min(1).optional(),
});

const PartAdditionalCostSchema = z.strictObject({
  name: z.string().trim(),
  cost: z.number(),
  url: z.string().trim().optional(),
});

const PartSubComponentSchema = z.strictObject({
  partId: mongoObjectId,
  qty: z.number().positive(),
});

const PartFieldsSchema = z.strictObject({
  customer: mongoObjectId,
  part: z.string().trim(),
  description: z.string().trim(),
  stock: z.number(),
  location: z.string().trim().nullish(),
  position: z.string().trim().optional(),
  productLink: z.string().trim().optional(),
  partFilesPath: z.string().trim().optional(),
  revision: z.string().trim().optional(),
  material: mongoObjectId.nullish(),
  customerSuppliedMaterial: z.boolean().optional(),
  materialCutType: z.enum(['blanks', 'bars']),
  materialLength: z.number(),
  blanksPerPart: z.number().positive().optional(),
  barLength: z.number(),
  remnantLength: z.number(),
  routing: z.array(PartRoutingOperationSchema),
  additionalCosts: z.array(PartAdditionalCostSchema),
  price: z.number(),
  subComponentIds: z.array(PartSubComponentSchema).optional(),
});

const CreatePartRequest = z.strictObject({
  data: PartFieldsSchema,
});

const UpdatePartRequest = z.strictObject({
  data: PartFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

const UpdatePartStockRequest = z.strictObject({
  id: mongoObjectId,
  amount: z.number(),
});

const isAssemblyValidationError = (error: unknown): error is Error => {
  if (!(error instanceof Error)) return false;
  return (
    error.message === 'A part cannot include itself as a sub-component.' ||
    error.message === 'Sub-components cannot create recursive assembly relationships.'
  );
};

// Pagination, filtering, and sorting for the parts table. All query parameters are optional.
router.get('/parts', async (c) => {
  const includeSubcomponents = c.req.query('includeSubcomponents');
  const data = await Parts.list({
    search: c.req.query('search'),
    customer: c.req.query('customer'),
    location: c.req.query('location'),
    position: c.req.query('position'),
    includeSubcomponents:
      includeSubcomponents === undefined ? undefined : includeSubcomponents === 'true',
    departments: c.req.query('departments'),
    sort: c.req.query('sort'),
    order: c.req.query('order') === 'desc' ? 'desc' : 'asc',
    limit: Number(c.req.query('limit')),
    offset: Number(c.req.query('offset')),
  });
  return c.json(data);
});

router.get('/parts/search', async (c) => {
  const search = c.req.query('search');
  if (!search || search.length < 2) {
    return c.json({ items: [] });
  }

  const items = await Parts.searchSummaries(search, Number(c.req.query('limit')));
  return c.json({ items });
});

// Assembly images that stand in for sub-components without their own, by part id
router.get('/parts/assembly-images', async (c) => {
  const images = await Parts.listAssemblyImages();
  return c.json(images);
});

// The image to show for each part, by id: its own, else its nearest pictured assembly's
router.get('/parts/images', async (c) => {
  return c.json(await Parts.listPartImages());
});

// Get distinct part locations for dropdowns and autocomplete
router.get('/parts/locations', async (c) => {
  const locations = await Parts.getPartLocations();
  return c.json(locations);
});

// Get distinct part positions for a given location
router.get('/parts/positions', async (c) => {
  const location = c.req.query('location');
  if (!location) throw new HttpError(400, 'location query parameter is required');

  const positions = await Parts.getPartPositions(location);
  return c.json(positions);
});

// Get part by id
async function getPart(c: Context<AppEnv>) {
  const id = c.req.param('id') ?? '';
  if (!isValidId(id)) throw new HttpError(400, 'Invalid part id');

  const part = await Parts.findById(id);
  if (!part) throw new HttpError(404, 'Part not found.');
  return c.json(part);
}

router.get('/parts/:id', getPart);
router.get('/parts/info/:id', getPart);

router.get('/parts/:id/sub-components', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid part id');

  const items = await Parts.listSubComponents(id);
  return c.json({ items });
});

router.get('/parts/:id/parents', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid part id');

  const items = await Parts.listParentAssemblies(id);
  return c.json({ items });
});

router.get('/parts/:id/relations', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid part id');

  const relations = await Parts.listRelations(id);
  return c.json(relations);
});

// Create new part
router.post(
  '/parts',
  requireKnownDevice,
  zValidator(
    'json',
    CreatePartRequest,
    invalid('Invalid part data.', 'Invalid part data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const doc = await Parts.create(data.data, c.get('deviceId'));
      return c.json(doc);
    } catch (e) {
      if (isAssemblyValidationError(e)) throw new HttpError(400, e.message);
      throw e;
    }
  },
);

// Update an existing part
router.put(
  '/parts',
  requireKnownDevice,
  zValidator(
    'json',
    UpdatePartRequest,
    invalid('Invalid part data.', 'Invalid part data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    try {
      const response = await Parts.update(data.data, c.get('deviceId'), {
        preserveManagedMediaFields: true,
      });
      return c.json(response);
    } catch (e) {
      if (isAssemblyValidationError(e)) throw new HttpError(400, e.message);
      throw e;
    }
  },
);

// Adjust or set stock by a specific amount (positive or negative)
router.put(
  '/parts/stock',
  requireKnownDevice,
  zValidator(
    'json',
    UpdatePartStockRequest,
    invalid('Invalid part stock data.', 'Invalid part stock data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const { status, part } = await Parts.stock(data.id, data.amount, c.get('deviceId'));
    return c.json(part, status as ContentfulStatusCode);
  },
);

export default router;
