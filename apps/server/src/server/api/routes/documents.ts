import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import logger from '../../../logger.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';
import Documents from '../services/documents_service.js';

const router = createRouter();

/** Part documents include drawings and CAD files, which run larger than photos. */
const uploadDocument = singleFile('document', {
  maxFileBytes: 100 * MB,
  tooLargeMessage: 'Document upload too large',
});

const PartDocumentEntityParams = z.strictObject({
  entityId: mongoObjectId,
});

const PartDocumentParams = z.strictObject({
  entityId: mongoObjectId,
  documentId: mongoObjectId,
});

router.get('/entities/part/:entityId/documents', async (c) => {
  const { success, data, error } = PartDocumentEntityParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid part id');
  }

  return c.json(await Documents.listForPart(data.entityId));
});

router.post('/entities/part/:entityId/upload', requireKnownDevice, uploadDocument, async (c) => {
  const { success, data, error } = PartDocumentEntityParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid part id');
  }
  const { file } = c.get('upload');
  if (!file) throw new HttpError(400, 'No document uploaded');

  return c.json(await Documents.uploadToPart(data.entityId, file, c.get('deviceId')));
});

router.delete('/entities/part/:entityId/documents/:documentId', requireKnownDevice, async (c) => {
  const { success, data, error } = PartDocumentParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid document request.');
  }

  await Documents.removeFromPart(data.entityId, data.documentId, c.get('deviceId'));
  return sendStatus(c, 204);
});

export default router;
