import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import Vendors from '../../../database/lib/vendor/vendor_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const VendorFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(20),
  homepage: z.string().trim().pipe(z.httpUrl()).optional(),
  logo: z.string().trim().optional(),
  coatings: z.array(z.string().trim()).optional(),
});

const CreateVendorRequest = z.strictObject({
  vendor: VendorFieldsSchema,
});

const UpdateVendorRequest = z.strictObject({
  vendor: VendorFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/vendors', async (c) => {
  const data = await Vendors.list();
  return c.json(data);
});

router.post(
  '/vendors',
  requireKnownDevice,
  zValidator(
    'json',
    CreateVendorRequest,
    invalid('Invalid vendor data provided.', 'Invalid vendor data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Vendors.create(data.vendor, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/vendors',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateVendorRequest,
    invalid('Invalid vendor data provided.', 'Invalid vendor data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Vendors.update(data.vendor, c.get('deviceId'));
    return c.json(doc);
  },
);

export default router;
