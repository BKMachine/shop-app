import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getErrorMessage, HttpError } from '@repo/utilities/errors';
import axios from 'axios';
import CustomerService from '../../../database/lib/customer/customer_service.js';
import type { ImageDoc } from '../../../database/lib/image/image_model.js';
import ImageService from '../../../database/lib/image/image_service.js';
import PartService from '../../../database/lib/part/part_service.js';
import ShipmentService from '../../../database/lib/shipment/shipment_service.js';
import ShipperService from '../../../database/lib/shipper/shipper_service.js';
import SupplierService from '../../../database/lib/supplier/supplier_service.js';
import ToolService from '../../../database/lib/tool/tool_service.js';
import VendorService from '../../../database/lib/vendor/vendor_service.js';
import { imageDir, tempDir } from '../../../directories.js';
import logger from '../../../logger.js';
import {
  autoAlignImage,
  autoCropImage,
  type BackgroundRemovalBackend,
  ImageProcessorClientError,
  isSkippableAutoAlignError,
  normalizeImage,
  processImageStack,
  removeImageBackground,
  rotateImage,
} from '../../../services/image_processor_client.js';
import { getEntityId, normalizeIdArray, toPlainEntity } from '../../../utilities/entities.js';
import type { UploadedFile } from '../../middleware/upload.js';
import { toPartMediaUpdate } from './part_media.js';

/** Records that show one image, which a new one replaces. */
export const singleImageEntityTypes = [
  'tool',
  'customer',
  'supplier',
  'shipper',
  'vendor',
] as const;
export type SingleImageEntityType = (typeof singleImageEntityTypes)[number];

/** Records with a gallery, whose first image is the main one. */
export type MultiImageEntityType = 'part' | 'shipment';

export type ImageEntityType = SingleImageEntityType | MultiImageEntityType;

export function isSingleImageEntityType(value: string): value is SingleImageEntityType {
  return (singleImageEntityTypes as readonly string[]).includes(value);
}

type ProcessedImage = { buffer: Buffer; mimeType: string; extension?: string };

type SerializableImage = {
  _id: { toString(): string } | string;
  relPath: string;
  createdAt: Date;
};

function serializeImage(image: SerializableImage, isMain = false): MyImageData {
  return {
    id: image._id.toString(),
    url: `/images/${image.relPath}`,
    createdAt: image.createdAt.toISOString(),
    isMain,
  };
}

/** A path under the image folder as it is stored and served, with forward slashes. */
function toRelPath(filePath: string): string {
  return path.relative(imageDir, filePath).replace(/\\/g, '/');
}

function getExtensionForMimeType(mimeType: string): string {
  const normalizedMimeType = mimeType.trim().toLowerCase().split(';')[0] ?? '';
  if (normalizedMimeType === 'image/jpeg') return '.jpg';
  if (normalizedMimeType === 'image/png') return '.png';
  if (normalizedMimeType === 'image/webp') return '.webp';
  if (normalizedMimeType === 'image/gif') return '.gif';
  return '.bin';
}

function getExtensionForDownload(mimeType: string, sourceUrl: string): string {
  const mimeTypeExtension = getExtensionForMimeType(mimeType);
  if (mimeTypeExtension !== '.bin') return mimeTypeExtension;

  try {
    const extension = path.extname(new URL(sourceUrl).pathname).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(extension)) return extension;
  } catch {
    return '.bin';
  }

  return '.bin';
}

function deleteImageFileIfPresent(relPath: string) {
  const filePath = path.join(imageDir, relPath);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
}

function copyFileWithFallback(sourcePath: string, destPath: string) {
  try {
    fs.copyFileSync(sourcePath, destPath);
    return;
  } catch (error) {
    const code =
      typeof error === 'object' && error && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';

    if (!['EPERM', 'ENOSYS', 'EXDEV'].includes(code)) {
      throw error;
    }
  }

  const sourceBuffer = fs.readFileSync(sourcePath);
  const sourceMode = fs.statSync(sourcePath).mode;
  fs.writeFileSync(destPath, sourceBuffer, { mode: sourceMode });
}

/** Saves a file in the temp folder under a new name, until it is attached to something. */
async function createTempImage(
  data: Buffer,
  extension: string,
  mimeType: string,
  deviceId: string,
): Promise<MyImageData> {
  const filename = `${randomUUID()}${extension}`;
  const filePath = path.join(tempDir, filename);
  fs.writeFileSync(filePath, data);

  const image = await ImageService.create(
    {
      filename,
      relPath: toRelPath(filePath),
      mimeType,
      status: 'temp',
      entityType: null,
      entityId: null,
    },
    deviceId,
  );
  return serializeImage(image);
}

function createTempImageFromProcessed(processed: ProcessedImage, deviceId: string) {
  return createTempImage(
    processed.buffer,
    processed.extension || getExtensionForMimeType(processed.mimeType),
    processed.mimeType,
    deviceId,
  );
}

async function findImage(id: string): Promise<ImageDoc> {
  const image = await ImageService.findById(id);
  if (!image) throw new HttpError(404, 'Image not found');
  return image;
}

/** A temp image and its file, which an edit reads to make a new temp image. */
async function findTempImageFile(id: string, notTempMessage: string) {
  const image = await findImage(id);
  if (image.status !== 'temp') throw new HttpError(400, notTempMessage);

  const sourcePath = path.join(imageDir, image.relPath);
  if (!fs.existsSync(sourcePath)) throw new HttpError(404, 'File missing on disk');
  return { image, sourcePath };
}

/**
 * What a failed edit answers with: an HttpError as it is, else the failure's message with the
 * image processor's status, or 500. With `notConfiguredIs503`, a backend that isn't set up is 503.
 */
function toProcessingError(err: unknown, notConfiguredIs503 = false): HttpError {
  if (err instanceof HttpError) return err;
  const message = getErrorMessage(err, 'Image processing failed');
  const fallback = notConfiguredIs503 && message.includes('not configured') ? 503 : 500;
  const status = err instanceof ImageProcessorClientError ? err.statusCode : fallback;
  return new HttpError(status, message, { cause: err, expose: true });
}

/** Runs an edit on a temp image's file and keeps the result as a new temp image. */
async function editTempImage(
  id: string,
  notTempMessage: string,
  deviceId: string,
  edit: (sourcePath: string) => Promise<ProcessedImage>,
  notConfiguredIs503 = false,
): Promise<MyImageData> {
  try {
    const { sourcePath } = await findTempImageFile(id, notTempMessage);
    return await createTempImageFromProcessed(await edit(sourcePath), deviceId);
  } catch (err) {
    throw toProcessingError(err, notConfiguredIs503);
  }
}

async function findSingleImageEntity(entityType: SingleImageEntityType, entityId: string) {
  if (entityType === 'tool') return ToolService.findById(entityId);
  if (entityType === 'customer') return CustomerService.findById(entityId);
  if (entityType === 'supplier') return SupplierService.findById(entityId);
  if (entityType === 'shipper') return ShipperService.findById(entityId);
  return VendorService.findById(entityId);
}

async function findMultiImageEntity(entityType: MultiImageEntityType, entityId: string) {
  if (entityType === 'part') return PartService.findById(entityId);
  return ShipmentService.findById(entityId);
}

/** Points a single-image record at its image: a tool's `img`, everyone else's `logo`. */
async function setSingleImageUrl(
  entityType: SingleImageEntityType,
  entity: unknown,
  imageUrl: string,
  deviceId: string,
) {
  const plainEntity = toPlainEntity(entity);
  const _id = String(plainEntity._id ?? '');

  if (entityType === 'tool') {
    const toolUpdate = {
      ...plainEntity,
      _id,
      vendor: getEntityId(plainEntity.vendor),
      supplier: getEntityId(plainEntity.supplier),
      img: imageUrl,
    } as ToolUpdate;
    await ToolService.update(toolUpdate, deviceId);
    return;
  }

  const logoUpdate = { ...plainEntity, _id, logo: imageUrl };
  if (entityType === 'customer') {
    await CustomerService.update(logoUpdate as CustomerUpdate, deviceId);
  } else if (entityType === 'supplier') {
    await SupplierService.update(logoUpdate as SupplierUpdate, deviceId);
  } else if (entityType === 'shipper') {
    await ShipperService.update(logoUpdate as ShipperUpdate, deviceId);
  } else {
    await VendorService.update(logoUpdate as VendorUpdate, deviceId);
  }
}

/** Removes an image's file and its record. */
async function deleteImage(image: ImageDoc, deviceId: string) {
  deleteImageFileIfPresent(image.relPath);
  await ImageService.remove(image._id.toString(), deviceId);
}

async function uploadFile(file: UploadedFile, deviceId: string): Promise<MyImageData> {
  const extension = (path.extname(file.originalname) || '.bin').toLowerCase();
  return createTempImage(file.buffer, extension, file.mimetype, deviceId);
}

async function uploadFromUrl(url: string, deviceId: string): Promise<MyImageData> {
  const resp = await axios.get(url, { responseType: 'arraybuffer' });
  const rawContentType = resp.headers['content-type'];
  const contentType =
    typeof rawContentType === 'string'
      ? rawContentType
      : Array.isArray(rawContentType)
        ? (rawContentType[0] ?? 'application/octet-stream')
        : 'application/octet-stream';

  return createTempImage(
    resp.data,
    getExtensionForDownload(contentType, url),
    contentType,
    deviceId,
  );
}

async function listTemps(): Promise<MyImageData[]> {
  const images = await ImageService.listTemps();
  return images.map((image) => serializeImage(image));
}

function removeBackground(
  id: string,
  backend: BackgroundRemovalBackend | undefined,
  deviceId: string,
) {
  return editTempImage(
    id,
    'Only temporary images can be background-processed',
    deviceId,
    (sourcePath) => removeImageBackground(sourcePath, { backend }),
    true,
  );
}

function autoCrop(id: string, deviceId: string) {
  return editTempImage(id, 'Only temporary images can be auto-cropped', deviceId, autoCropImage);
}

/** Straightens a temp image; one already straight enough comes back as it is. */
async function autoAlign(id: string, deviceId: string): Promise<MyImageData> {
  let image: ImageDoc | undefined;
  try {
    const found = await findTempImageFile(id, 'Only temporary images can be auto-aligned');
    image = found.image;
    return await createTempImageFromProcessed(await autoAlignImage(found.sourcePath), deviceId);
  } catch (err) {
    if (image && isSkippableAutoAlignError(err)) return serializeImage(image);
    throw toProcessingError(err);
  }
}

function processStack(
  id: string,
  stage: 1 | 2 | 3,
  backend: BackgroundRemovalBackend | undefined,
  deviceId: string,
) {
  return editTempImage(
    id,
    'Only temporary images can be processed',
    deviceId,
    (sourcePath) => processImageStack(sourcePath, stage, { backend: backend ?? null }),
    true,
  );
}

function rotate(id: string, direction: 'cw' | 'ccw', deviceId: string) {
  return editTempImage(id, 'Only temporary images can be rotated', deviceId, (sourcePath) =>
    rotateImage(sourcePath, direction === 'cw' ? 90 : -90),
  );
}

/**
 * Moves a temp image into its record's folder and links it there: first or last in a part's
 * gallery, last in a shipment's, or in place of a single-image record's old image.
 */
async function attach(
  id: string,
  target: { entityType: ImageEntityType; entityId: string; setAsMain?: boolean },
  deviceId: string,
): Promise<MyImageData> {
  const { entityType, entityId, setAsMain } = target;
  const image = await findImage(id);
  if (image.status !== 'temp') throw new HttpError(400, 'Image is already attached');

  const oldPath = path.join(imageDir, image.relPath);
  if (!fs.existsSync(oldPath)) throw new HttpError(404, 'File missing on disk');

  const destDir = path.join(imageDir, `${entityType}s`, entityId);
  if (!fs.existsSync(destDir)) fs.mkdirSync(destDir, { recursive: true });

  let destPath = path.join(destDir, image.filename);
  fs.renameSync(oldPath, destPath);

  let destFilename = image.filename;
  let mimeType = image.mimeType;

  // Shipment images never pass through remove-background/auto-crop/etc.,
  // so this is the only place they get the same oversized-upload
  // resize/shrink other entity types get as a side effect of processing.
  if (entityType === 'shipment') {
    try {
      const normalized = await normalizeImage(destPath);
      const normalizedFilename = `${path.parse(image.filename).name}${normalized.extension}`;
      const normalizedPath = path.join(destDir, normalizedFilename);
      fs.writeFileSync(normalizedPath, normalized.buffer);
      if (normalizedPath !== destPath) fs.unlinkSync(destPath);
      destPath = normalizedPath;
      destFilename = normalizedFilename;
      mimeType = normalized.mimeType;
    } catch (error) {
      logger.warn(`Image normalize failed for attached image ${id}: ${getErrorMessage(error)}`);
    }
  }

  const newRelPath = toRelPath(destPath);
  const plainImage = toPlainEntity(image);
  const updatedImage = await ImageService.update(
    {
      ...(plainImage as unknown as ImageUpdate),
      _id: String(plainImage._id ?? ''),
      filename: destFilename,
      relPath: newRelPath,
      mimeType,
      status: 'attached',
      entityType,
      entityId,
    },
    deviceId,
  );
  if (!updatedImage) throw new HttpError(500, 'Failed to persist attached image');

  if (entityType === 'part') {
    const part = await PartService.findById(entityId);
    if (part) {
      const partUpdate = toPartMediaUpdate(part);
      // Taken out first in case it is being attached again.
      const imageIds = (partUpdate.imageIds ?? []).filter((imageId) => imageId !== id);
      if (setAsMain) {
        imageIds.unshift(id);
        partUpdate.img = `/images/${newRelPath}`;
      } else {
        imageIds.push(id);
      }
      partUpdate.imageIds = imageIds;
      await PartService.update(partUpdate, deviceId);
    }
  }

  if (entityType === 'shipment') {
    await ShipmentService.addImage(entityId, id, deviceId);
  }

  if (isSingleImageEntityType(entityType)) {
    const entity = await findSingleImageEntity(entityType, entityId);
    if (entity) {
      const priorImages = await ImageService.listByEntity(entityType, entityId);
      for (const priorImage of priorImages) {
        if (priorImage._id.toString() === updatedImage._id.toString()) continue;
        await deleteImage(priorImage, deviceId);
      }

      await setSingleImageUrl(entityType, entity, `/images/${newRelPath}`, deviceId);
    }
  }

  return serializeImage(updatedImage, isSingleImageEntityType(entityType) || Boolean(setAsMain));
}

/** Makes one of a part's images its main one: first in its gallery and its `img`. */
async function promoteToMain(id: string, partId: string, deviceId: string): Promise<MyImageData> {
  const image = await findImage(id);

  const part = await PartService.findById(partId);
  if (!part) throw new HttpError(404, 'Part not found');

  const partUpdate = toPartMediaUpdate(part);
  partUpdate.imageIds = [id, ...(partUpdate.imageIds ?? []).filter((imageId) => imageId !== id)];
  partUpdate.img = `/images/${image.relPath}`;
  await PartService.update(partUpdate, deviceId);

  return serializeImage(image, true);
}

/** A part's or shipment's gallery, main image first, or a tool's images, newest first. */
async function listForEntity(
  entityType: MultiImageEntityType | 'tool',
  entityId: string,
): Promise<MyImageData[]> {
  if (entityType === 'tool') {
    const tool = await findSingleImageEntity('tool', entityId);
    if (!tool) throw new HttpError(404, 'Tool not found');

    const images = await ImageService.listByEntity('tool', entityId);
    return images.map((img, index) => serializeImage(img, index === 0));
  }

  const entity = await findMultiImageEntity(entityType, entityId);
  if (!entity) throw new HttpError(404, `${entityType} not found`);
  if (!entity.imageIds || entity.imageIds.length === 0) return [];

  const orderedImageIds = entity.imageIds.map((imageId: unknown) => String(imageId));
  const mainImageId = orderedImageIds[0] || '';
  const images = await ImageService.listByIds(orderedImageIds);

  const imageMap = new Map(images.map((img) => [img._id.toString(), img]));
  return orderedImageIds
    .map((imageId: string) => imageMap.get(imageId))
    .filter((img): img is ImageDoc => Boolean(img))
    .sort((left, right) => {
      if (left._id.toString() === mainImageId) return -1;
      if (right._id.toString() === mainImageId) return 1;
      return left.createdAt.getTime() - right.createdAt.getTime();
    })
    .map((img) => serializeImage(img, img._id.toString() === mainImageId));
}

/** Copies an attached image to a new temp image, so it can be edited without changing it. */
async function copyToTemp(
  entityType: MultiImageEntityType | 'tool',
  entityId: string,
  imageId: string,
  deviceId: string,
): Promise<MyImageData> {
  try {
    if (entityType !== 'tool') {
      const entity = await findMultiImageEntity(entityType, entityId);
      if (!entity) throw new HttpError(404, `${entityType} not found`);
    }

    const image = await findImage(imageId);
    if (image.status !== 'attached') {
      throw new HttpError(400, 'Only attached images can be copied to temp');
    }
    if (image.entityType !== entityType || image.entityId?.toString() !== entityId) {
      throw new HttpError(404, `Image is not attached to this ${entityType}`);
    }

    const sourcePath = path.join(imageDir, image.relPath);
    if (!fs.existsSync(sourcePath)) throw new HttpError(404, 'File missing on disk');

    const ext = path.extname(image.filename || image.relPath) || '.png';
    const tempFilename = `${randomUUID()}${ext.toLowerCase()}`;
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
    const destPath = path.join(tempDir, tempFilename);
    copyFileWithFallback(sourcePath, destPath);

    const tempImage = await ImageService.create(
      {
        filename: tempFilename,
        relPath: toRelPath(destPath),
        mimeType: image.mimeType,
        status: 'temp',
        entityType: null,
        entityId: null,
      },
      deviceId,
    );
    return serializeImage(tempImage);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const message = getErrorMessage(err, 'Image processing failed');
    throw new HttpError(500, message, { cause: err, expose: true });
  }
}

/** Adds an image to the end of a part's gallery, leaving its main image as it is. */
async function addToPartGallery(
  partId: string,
  imageId: string,
  deviceId: string,
): Promise<MyImageData> {
  const image = await findImage(imageId);

  const part = await PartService.findById(partId);
  if (!part) throw new HttpError(404, 'Part not found');

  const partUpdate = toPartMediaUpdate(part);
  const imageIds = partUpdate.imageIds ?? [];
  if (imageIds.includes(imageId)) throw new HttpError(400, 'Image already added to part');

  partUpdate.imageIds = [...imageIds, imageId];
  await PartService.update(partUpdate, deviceId);

  return serializeImage(image);
}

async function removeTemp(id: string, deviceId: string): Promise<void> {
  const image = await findImage(id);
  if (image.status !== 'temp') throw new HttpError(400, 'Only temporary images can be deleted');
  await deleteImage(image, deviceId);
}

async function removeAllTemps(deviceId: string): Promise<{ count: number; ids: string[] }> {
  const tempImages = await ImageService.listTemps();
  const ids: string[] = [];

  for (const image of tempImages) {
    deleteImageFileIfPresent(image.relPath);
    ids.push(image._id.toString());
  }

  const count = await ImageService.removeAllTemps(ids, deviceId);
  return { count, ids };
}

/**
 * Takes an image out of a part's or shipment's gallery and deletes it. Says which image is main
 * now, and for a part the URL its `img` was set to.
 */
async function removeFromGallery(
  entityType: MultiImageEntityType,
  entityId: string,
  imageId: string,
  deviceId: string,
): Promise<{ nextMainImageId: string; nextMainImageUrl: string }> {
  const entity = await findMultiImageEntity(entityType, entityId);
  if (!entity) throw new HttpError(404, `${entityType} not found`);

  const imageIds = normalizeIdArray(entity.imageIds) ?? [];
  const image = await findImage(imageId);
  if (!imageIds.includes(imageId)) {
    throw new HttpError(404, `Image is not attached to this ${entityType}`);
  }

  let nextMainImageId = '';
  let nextMainImageUrl = '';

  if (entityType === 'part') {
    const partUpdate = toPartMediaUpdate(entity);
    const remainingImageIds = imageIds.filter((id) => id !== imageId);
    partUpdate.imageIds = remainingImageIds;

    nextMainImageId = remainingImageIds[0] ?? '';
    if (nextMainImageId) {
      const nextMainImage = await ImageService.findById(nextMainImageId);
      nextMainImageUrl = nextMainImage ? `/images/${nextMainImage.relPath}` : '';
    }
    partUpdate.img = nextMainImageUrl;

    await PartService.update(partUpdate, deviceId);
  } else {
    const updatedShipment = await ShipmentService.removeImage(entityId, imageId, deviceId);
    nextMainImageId = normalizeIdArray(updatedShipment.imageIds)?.[0] ?? '';
  }

  await deleteImage(image, deviceId);
  return { nextMainImageId, nextMainImageUrl };
}

/** Deletes a single-image record's image and clears its link. Gives the deleted image's id. */
async function removeSingleImage(
  entityType: SingleImageEntityType,
  entityId: string,
  deviceId: string,
): Promise<string> {
  const entity = await findSingleImageEntity(entityType, entityId);
  if (!entity) throw new HttpError(404, 'Entity not found');

  const image = await ImageService.findLatestByEntity(entityType, entityId);
  if (image) await deleteImage(image, deviceId);

  await setSingleImageUrl(entityType, entity, '', deviceId);
  return image?._id.toString() || '';
}

export default {
  uploadFile,
  uploadFromUrl,
  listTemps,
  removeBackground,
  autoCrop,
  autoAlign,
  processStack,
  rotate,
  attach,
  promoteToMain,
  listForEntity,
  copyToTemp,
  addToPartGallery,
  removeTemp,
  removeAllTemps,
  removeFromGallery,
  removeSingleImage,
};
