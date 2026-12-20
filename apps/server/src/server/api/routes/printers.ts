import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import PrinterService from '../../../database/lib/printer/printer_service.js';
import logger from '../../../logger.js';
import { IppError, printPdf } from '../../../services/ipp_service.js';
import {
  buildPhotoPdf,
  MAX_CAPTION_LENGTH,
  MAX_TIMESTAMP_LENGTH,
  UnsupportedImageError,
} from '../../../services/photo_print_service.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';
import { invalid } from '../../validation.js';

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

function isDuplicateKeyError(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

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
    try {
      const printer = await PrinterService.create(data.printer);
      return c.json(printer);
    } catch (e) {
      if (isDuplicateKeyError(e)) {
        throw new HttpError(409, 'A printer with that name or hostname already exists.');
      }
      throw e;
    }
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
    try {
      const printer = await PrinterService.update(data.printer);
      return c.json(printer);
    } catch (e) {
      if (isDuplicateKeyError(e)) {
        throw new HttpError(409, 'A printer with that name or hostname already exists.');
      }
      throw e;
    }
  },
);

// Print a photo from the Android app: multipart with `image` (JPEG or PNG),
// `timestamp` (the capture time in the device's local time) and optional `caption`.
router.post('/printers/:id/print', requireKnownDevice, uploadPhoto, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid printer id.');
  const { file, fields } = c.get('upload');
  if (!file) throw new HttpError(400, 'No image uploaded.');

  const { success, data, error } = PrintPhotoRequest.safeParse(fields);
  if (!success) {
    logger.error('Invalid photo print request:', error.message);
    throw new HttpError(400, 'Invalid photo print request.');
  }

  try {
    const printer = await PrinterService.findById(id);
    if (!printer) throw new HttpError(404, 'Printer not found.');

    const pdf = await buildPhotoPdf({
      image: file.buffer,
      caption: data.caption,
      timestamp: data.timestamp,
    });

    const deviceName = c.get('device').displayName || c.get('deviceId');
    const result = await printPdf(printer.hostname, pdf, {
      jobName: data.caption ? `Photo - ${data.caption}` : 'Photo',
      userName: deviceName,
    });

    logger.info(`Photo printed on ${printer.name} (${printer.hostname}) for device ${deviceName}`);
    return c.json({ printer: printer.name, jobId: result.jobId });
  } catch (e) {
    if (e instanceof UnsupportedImageError) throw new HttpError(415, e.message);
    if (e instanceof IppError) {
      logger.warn(`Photo print failed: ${e.message}`);
      throw new HttpError(502, e.message, { expose: true });
    }
    throw e;
  }
});

export default router;
