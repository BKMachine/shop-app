import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import PrinterService from '../../../database/lib/printer/printer_service.js';
import logger from '../../../logger.js';
import { MAX_CAPTION_LENGTH, MAX_TIMESTAMP_LENGTH } from '../../../services/photo_print_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice, requireKnownDeviceToPrint } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';
import { invalid } from '../../validation.js';
import Print from '../services/print_service.js';

const router = createRouter();

// Photos are printed straight from memory and never stored.
const uploadPhoto = singleFile('image', {
  maxFileBytes: 25 * MB,
  tooLargeMessage: 'Image upload too large',
});

const hostnamePattern =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

const PrinterFieldsSchema = z.strictObject({
  name: z.string().trim().min(1).max(40),
  hostname: z.string().trim().toLowerCase().regex(hostnamePattern, 'Invalid hostname'),
  showInAndroid: z.boolean(),
});

const CreatePrinterRequest = z.strictObject({
  printer: PrinterFieldsSchema,
});

const UpdatePrinterRequest = z.strictObject({
  printer: PrinterFieldsSchema.extend({
    _id: mongoObjectId,
    __v: z.number().optional(),
  }),
});

const PrintPhotoRequest = z.object({
  caption: z.string().trim().max(MAX_CAPTION_LENGTH).optional(),
  timestamp: z.string().trim().min(1).max(MAX_TIMESTAMP_LENGTH),
});

router.get('/printers', async (c) => {
  const printers = await PrinterService.list();
  return c.json(printers);
});

router.post(
  '/printers',
  requireKnownDevice,
  zValidator(
    'json',
    CreatePrinterRequest,
    invalid('Invalid printer data provided.', 'Invalid printer data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    return c.json(await PrinterService.create(data.printer));
  },
);

router.put(
  '/printers',
  requireKnownDevice,
  zValidator(
    'json',
    UpdatePrinterRequest,
    invalid('Invalid printer data provided.', 'Invalid printer data provided:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    return c.json(await PrinterService.update(data.printer));
  },
);

// Print a photo from the Android app: multipart with `image` (JPEG or PNG),
// `timestamp` (the capture time in the device's local time) and optional `caption`.
router.post('/printers/:id/print', requireKnownDeviceToPrint, uploadPhoto, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid printer id.');
  const { file, fields } = c.get('upload');
  if (!file) throw new HttpError(400, 'No image uploaded.');

  const { success, data, error } = PrintPhotoRequest.safeParse(fields);
  if (!success) {
    logger.error('Invalid photo print request:', error.message);
    throw new HttpError(400, 'Invalid photo print request.');
  }

  const printed = await Print.printPhoto(
    id,
    { image: file.buffer, caption: data.caption, timestamp: data.timestamp },
    c.get('device').displayName || c.get('deviceId'),
  );
  if (!printed) throw new HttpError(404, 'Printer not found.');
  return c.json(printed);
});

export default router;
