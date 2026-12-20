import { zValidator } from '@hono/zod-validator';
import * as z from 'zod';
import Shippers from '../../../database/lib/shipper/shipper_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const ShipperFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(20),
  homepage: z.string().trim().pipe(z.httpUrl()).optional(),
  logo: z.string().trim().optional(),
});

const CreateShipperRequest = z.strictObject({
  shipper: ShipperFieldsSchema,
});

const UpdateShipperRequest = z.strictObject({
  shipper: ShipperFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/shippers', async (c) => {
  const data = await Shippers.list();
  return c.json(data);
});

router.post(
  '/shippers',
  requireKnownDevice,
  zValidator(
    'json',
    CreateShipperRequest,
    invalid('Invalid shipper data provided.', 'Invalid shipper data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Shippers.create(data.shipper, c.get('deviceId'));
    return c.json(doc);
  },
);

router.put(
  '/shippers',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateShipperRequest,
    invalid('Invalid shipper data provided.', 'Invalid shipper data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const doc = await Shippers.update(data.shipper, c.get('deviceId'));
    return c.json(doc);
  },
);

export default router;
