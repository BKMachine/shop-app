import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import DocumentService from '../../../database/lib/document/document_service.js';
import PartService from '../../../database/lib/part/part_service.js';
import { documentDir } from '../../../directories.js';
import logger from '../../../logger.js';
import { getEntityId, normalizeIdArray, toPlainEntity } from '../../../utilities/entities.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter, sendStatus } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';

const router = createRouter();

// Handlers here catch failures and answer them with a 500 of their own; the HttpErrors they throw
// on purpose (a 404 for a missing part, say) are let through first so they keep their status.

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

type PartDocumentUpdate = Omit<Part, 'customer' | 'material' | 'imageIds' | 'documentIds'> & {
  customer: string;
  material?: string | null;
  imageIds?: string[];
  documentIds?: string[];
};

function normalizePartDocumentUpdate(part: unknown): PartDocumentUpdate {
  const plainPart = toPlainEntity(part);

  return {
    ...(plainPart as unknown as Part),
    _id: String(plainPart._id ?? ''),
    customer: getEntityId(plainPart.customer) ?? '',
    material: getEntityId(plainPart.material) ?? null,
    imageIds: normalizeIdArray(plainPart.imageIds),
    documentIds: normalizeIdArray(plainPart.documentIds),
  };
}

function mutateDocumentResponse(document: unknown): MyDocumentData {
  const plainDocument =
    document && typeof document === 'object' && 'toObject' in document
      ? ((document as { toObject(): unknown }).toObject() as Record<string, unknown>)
      : (document as Record<string, unknown>);
  const { _id, relPath, ...rest } = plainDocument;

  return {
    ...(rest as Omit<MyDocumentData, 'id' | 'url'>),
    id: String(_id),
    url: `/documents/${String(relPath)}`,
  };
}

router.get('/entities/part/:entityId/documents', async (c) => {
  const { success, data, error } = PartDocumentEntityParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid part id');
  }
  const { entityId } = data;

  try {
    const documents = await DocumentService.listByEntity('part', entityId);
    return c.json(documents.map((document) => mutateDocumentResponse(document)));
  } catch (err) {
    throw new HttpError(500, 'Failed to load documents', { cause: err });
  }
});

router.post('/entities/part/:entityId/upload', requireKnownDevice, uploadDocument, async (c) => {
  const { success, data, error } = PartDocumentEntityParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid part id');
  }
  const { entityId } = data;
  const { file } = c.get('upload');
  if (!file) throw new HttpError(400, 'No document uploaded');

  try {
    const part = await PartService.findById(entityId);
    if (!part) throw new HttpError(404, 'Part not found');

    const originalExt = path.extname(file.originalname);
    const normalizedExt = originalExt ? originalExt.toLowerCase() : '';
    const filename = `${randomUUID()}${normalizedExt}`;
    const destDir = path.join(documentDir, 'parts', entityId);

    if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

    const destPath = path.join(destDir, filename);
    fs.writeFileSync(destPath, file.buffer);

    const relPath = path.relative(documentDir, destPath).replace(/\\/g, '/');
    const document = await DocumentService.create(
      {
        filename,
        originalName: file.originalname,
        relPath,
        mimeType: file.mimetype,
        extension: normalizedExt,
        size: file.size,
        entityType: 'part',
        entityId,
      },
      c.get('deviceId'),
    );

    const documentId = document._id.toString();
    const partUpdate = normalizePartDocumentUpdate(part);
    partUpdate.documentIds = [
      documentId,
      ...(partUpdate.documentIds ?? []).filter((id) => id !== documentId),
    ];
    await PartService.update(partUpdate, c.get('deviceId'));

    return c.json(mutateDocumentResponse(document));
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(500, 'Failed to upload document', { cause: err });
  }
});

router.delete('/entities/part/:entityId/documents/:documentId', requireKnownDevice, async (c) => {
  const { success, data, error } = PartDocumentParams.safeParse(c.req.param());
  if (!success) {
    logger.error('Invalid document params provided:', error.message);
    throw new HttpError(400, 'Invalid document request.');
  }
  const { entityId, documentId } = data;

  try {
    const document = await DocumentService.findById(documentId);
    if (document?.entityType !== 'part' || document.entityId?.toString() !== entityId) {
      throw new HttpError(404, 'Document not found');
    }

    const part = await PartService.findById(entityId);
    if (!part) throw new HttpError(404, 'Part not found');

    const filePath = path.join(documentDir, document.relPath);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

    await DocumentService.remove(documentId, c.get('deviceId'));

    const partUpdate = normalizePartDocumentUpdate(part);
    partUpdate.documentIds = (partUpdate.documentIds ?? []).filter((id) => id !== documentId);
    await PartService.update(partUpdate, c.get('deviceId'));

    return sendStatus(c, 204);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(500, 'Failed to delete document', { cause: err });
  }
});

export default router;
