import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import Suppliers from '../../../database/lib/supplier/supplier_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const SupplierFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(20),
  homepage: z.string().trim().pipe(z.httpUrl()).optional(),
  logo: z.string().trim().optional(),
});

const CreateSupplierRequest = z.strictObject({
  supplier: SupplierFieldsSchema,
});

const UpdateSupplierRequest = z.strictObject({
  supplier: SupplierFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/suppliers', async (c) => {
  const data = await Suppliers.list();
  return c.json(data);
});

router.post(
  '/suppliers',
  requireKnownDevice,
  zValidator(
    'json',
    CreateSupplierRequest,
    invalid('Invalid supplier data provided.', 'Invalid supplier data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Suppliers.create(data.supplier, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/suppliers',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateSupplierRequest,
    invalid('Invalid supplier data provided.', 'Invalid supplier data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Suppliers.update(data.supplier, c.get('deviceId'));
    return c.json(doc);
  },
);

export default router;
