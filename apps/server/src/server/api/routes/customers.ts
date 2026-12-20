import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import Customers from '../../../database/lib/customer/customer_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const CustomerFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(20),
  homepage: z.string().trim().pipe(z.httpUrl()).optional(),
  logo: z.string().trim().optional(),
  color: z
    .string()
    .trim()
    .regex(/^(#[0-9a-f]{6})?$/i)
    .optional(),
});

const CreateCustomerRequest = z.strictObject({
  customer: CustomerFieldsSchema,
});

const UpdateCustomerRequest = z.strictObject({
  customer: CustomerFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/customers', async (c) => {
  const data = await Customers.list();
  return c.json(data);
});

router.post(
  '/customers',
  requireKnownDevice,
  zValidator(
    'json',
    CreateCustomerRequest,
    invalid('Invalid customer data provided.', 'Invalid customer data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Customers.create(data.customer, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/customers',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateCustomerRequest,
    invalid('Invalid customer data provided.', 'Invalid customer data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Customers.update(data.customer, c.get('deviceId'));
    return c.json(doc);
  },
);

export default router;
