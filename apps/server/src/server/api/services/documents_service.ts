import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '@repo/utilities/errors';
import DocumentService from '../../../database/lib/document/document_service.js';
import PartService from '../../../database/lib/part/part_service.js';
import { documentDir } from '../../../directories.js';
import type { UploadedFile } from '../../middleware/upload.js';
import { toPartMediaUpdate } from './part_media.js';

function serializeDocument(document: unknown): MyDocumentData {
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

async function listForPart(partId: string): Promise<MyDocumentData[]> {
  const documents = await DocumentService.listByEntity('part', partId);
  return documents.map((document) => serializeDocument(document));
}

/** Files a document under the part's folder and puts it first in the part's documents. */
async function uploadToPart(
  partId: string,
  file: UploadedFile,
  deviceId: string,
): Promise<MyDocumentData> {
  const part = await PartService.findById(partId);
  if (!part) throw new HttpError(404, 'Part not found');

  const extension = path.extname(file.originalname).toLowerCase();
  const filename = `${randomUUID()}${extension}`;
  const destDir = path.join(documentDir, 'parts', partId);
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

  const destPath = path.join(destDir, filename);
  fs.writeFileSync(destPath, file.buffer);

  const document = await DocumentService.create(
    {
      filename,
      originalName: file.originalname,
      relPath: path.relative(documentDir, destPath).replace(/\\/g, '/'),
      mimeType: file.mimetype,
      extension,
      size: file.size,
      entityType: 'part',
      entityId: partId,
    },
    deviceId,
  );

  const documentId = document._id.toString();
  const partUpdate = toPartMediaUpdate(part);
  partUpdate.documentIds = [
    documentId,
    ...(partUpdate.documentIds ?? []).filter((id) => id !== documentId),
  ];
  await PartService.update(partUpdate, deviceId);

  return serializeDocument(document);
}

/** Deletes a part's document, file and all, and takes it off the part. */
async function removeFromPart(partId: string, documentId: string, deviceId: string) {
  const document = await DocumentService.findById(documentId);
  if (document?.entityType !== 'part' || document.entityId?.toString() !== partId) {
    throw new HttpError(404, 'Document not found');
  }

  const part = await PartService.findById(partId);
  if (!part) throw new HttpError(404, 'Part not found');

  const filePath = path.join(documentDir, document.relPath);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

  await DocumentService.remove(documentId, deviceId);

  const partUpdate = toPartMediaUpdate(part);
  partUpdate.documentIds = (partUpdate.documentIds ?? []).filter((id) => id !== documentId);
  await PartService.update(partUpdate, deviceId);
}

export default {
  listForPart,
  uploadToPart,
  removeFromPart,
};
