import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import Shipments from '../../../database/lib/shipment/shipment_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireAdmin, requireKnownDevice } from '../../middleware/knownDevices.js';
import { invalid } from '../../validation.js';

const router = createRouter();

const ShipmentFieldsSchema = z.strictObject({
  shippedAt: z.coerce.date(),
  customer: mongoObjectId.nullish(),
  shipper: mongoObjectId.nullish(),
  orderNumber: z.string().trim().optional(),
  trackingNumber: z.string().trim().optional(),
  carrier: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  imageIds: z.array(mongoObjectId).optional(),
});

const CreateShipmentRequest = z.strictObject({
  shipment: ShipmentFieldsSchema,
});

const UpdateShipmentRequest = z.strictObject({
  shipment: ShipmentFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

router.get('/shipments', async (c) => {
  const data = await Shipments.list({
    from: c.req.query('from'),
    to: c.req.query('to'),
    customer: c.req.query('customer'),
    search: c.req.query('search'),
    limit: Number(c.req.query('limit')),
    offset: Number(c.req.query('offset')),
  });
  return c.json(data);
});

router.get('/shipments/:id', async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid shipment id');

  const shipment = await Shipments.findById(id);
  if (!shipment) throw new HttpError(404, 'Shipment not found.');
  return c.json(shipment);
});

router.post(
  '/shipments',
  requireKnownDevice,
  zValidator(
    'json',
    CreateShipmentRequest,
    invalid('Invalid shipment data.', 'Invalid shipment data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const shipment = await Shipments.create(data.shipment, c.get('deviceId'));
    return c.json(shipment);
  },
);

router.put(
  '/shipments',
  requireKnownDevice,
  zValidator(
    'json',
    UpdateShipmentRequest,
    invalid('Invalid shipment data.', 'Invalid shipment data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    const shipment = await Shipments.update(data.shipment, c.get('deviceId'));
    return c.json(shipment);
  },
);

router.delete('/shipments/:id', requireKnownDevice, requireAdmin, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid shipment id');

  const removed = await Shipments.remove(id, c.get('deviceId'));
  if (!removed) throw new HttpError(404, 'Shipment not found.');
  return c.json({ success: true, id });
});

export default router;
