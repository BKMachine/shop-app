import { zValidator } from '@hono/zod-validator';
import { HttpError } from '@repo/utilities/errors';
import * as z from 'zod';
import { isValidId } from '../../../database/index.js';
import mongoObjectId from '../../../utilities/mongoObjectId.js';
import { createRouter } from '../../context.js';
import { requireKnownDevice } from '../../middleware/knownDevices.js';
import { MB, singleFile } from '../../middleware/upload.js';
import { invalid } from '../../validation.js';
import Images, { isSingleImageEntityType } from '../services/images_service.js';

const router = createRouter();
const imageIdParam = zValidator(
  'param',
  z.object({ id: mongoObjectId }),
  invalid('Invalid image id'),
);

// As large as the image processor accepts, which shrinks anything bigger than it keeps.
const uploadImage = singleFile('image', {
  maxFileBytes: 50 * MB,
  tooLargeMessage: 'Image upload too large',
});

const backgroundRemovalBackendSchema = z.enum(['birefnet', 'rembg']);

const UploadUrlRequest = z.strictObject({
  url: z.string().trim().pipe(z.url()),
});

const RemoveBackgroundRequest = z.strictObject({
  backend: backgroundRemovalBackendSchema.optional(),
});

const ProcessStackRequest = z.strictObject({
  stage: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  backend: backgroundRemovalBackendSchema.optional(),
});

const RotateImageRequest = z.strictObject({
  direction: z.enum(['cw', 'ccw']),
});

const AttachImageRequest = z.strictObject({
  entityType: z.enum(['tool', 'part', 'customer', 'supplier', 'shipper', 'vendor', 'shipment']),
  entityId: mongoObjectId,
  setAsMain: z.boolean().optional(),
});

const PromoteImageRequest = z.strictObject({
  entityType: z.literal('part'),
  entityId: mongoObjectId,
});

// Upload a temp image via file
router.post('/uploads/file', requireKnownDevice, uploadImage, async (c) => {
  const { file } = c.get('upload');
  if (!file) throw new HttpError(400, 'No file uploaded');

  return c.json(await Images.uploadFile(file, c.get('deviceId')));
});

// Upload a temp image via URL
router.post(
  '/uploads/url',
  requireKnownDevice,
  zValidator(
    'json',
    UploadUrlRequest,
    invalid('Invalid image URL upload request', 'Invalid image URL upload request:'),
  ),
  async (c) => {
    const data = c.req.valid('json');
    return c.json(await Images.uploadFromUrl(data.url, c.get('deviceId')));
  },
);

// Get temporary images
router.get('/uploads/temps', async (c) => {
  return c.json(await Images.listTemps());
});

router.post(
  '/uploads/:id/remove-background',
  requireKnownDevice,
  imageIdParam,
  zValidator(
    'json',
    RemoveBackgroundRequest,
    invalid('Invalid remove background request.', 'Invalid remove-background request:'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await Images.removeBackground(id, data.backend, c.get('deviceId')));
  },
);

router.post('/uploads/:id/auto-crop', requireKnownDevice, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid image id');

  return c.json(await Images.autoCrop(id, c.get('deviceId')));
});

router.post('/uploads/:id/auto-align', requireKnownDevice, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid image id');

  return c.json(await Images.autoAlign(id, c.get('deviceId')));
});

router.post(
  '/uploads/:id/process-stack',
  requireKnownDevice,
  imageIdParam,
  zValidator(
    'json',
    ProcessStackRequest,
    invalid('Invalid image processing request.', 'Invalid process-stack request:'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await Images.processStack(id, data.stage, data.backend, c.get('deviceId')));
  },
);

router.post(
  '/uploads/:id/rotate',
  requireKnownDevice,
  imageIdParam,
  zValidator(
    'json',
    RotateImageRequest,
    invalid('Invalid image rotation request.', 'Invalid rotate request:'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await Images.rotate(id, data.direction, c.get('deviceId')));
  },
);

// Attach an image to an entity
router.post(
  '/uploads/:id/attach',
  requireKnownDevice,
  imageIdParam,
  zValidator(
    'json',
    AttachImageRequest,
    invalid('Invalid image attachment request.', 'Invalid attach-image request:'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await Images.attach(id, data, c.get('deviceId')));
  },
);

// Promote an existing image to be the main image for an entity
router.post(
  '/:id/promote-to-main',
  requireKnownDevice,
  imageIdParam,
  zValidator(
    'json',
    PromoteImageRequest,
    invalid('Invalid image promotion request.', 'Invalid promote-image request:'),
  ),
  async (c) => {
    const { id } = c.req.valid('param');
    const data = c.req.valid('json');
    return c.json(await Images.promoteToMain(id, data.entityId, c.get('deviceId')));
  },
);

// Get all images for a specific entity
router.get('/entities/:entityType/:entityId/images', async (c) => {
  const { entityType, entityId } = c.req.param();
  if (!entityType) throw new HttpError(400, 'Invalid entityType');
  if (!isValidId(entityId)) throw new HttpError(400, 'Invalid entityId');
  if (entityType !== 'part' && entityType !== 'tool' && entityType !== 'shipment') {
    throw new HttpError(400, 'Image listing is only for parts, tools, and shipments');
  }

  return c.json(await Images.listForEntity(entityType, entityId));
});

router.post(
  '/entities/:entityType/:entityId/images/:imageId/copy-to-temp',
  requireKnownDevice,
  async (c) => {
    const { entityType, entityId, imageId } = c.req.param();
    if (!entityType) throw new HttpError(400, 'Invalid entityType');
    if (!isValidId(entityId)) throw new HttpError(400, 'Invalid entityId');
    if (!isValidId(imageId)) throw new HttpError(400, 'Invalid imageId');
    if (entityType !== 'part' && entityType !== 'tool' && entityType !== 'shipment') {
      throw new HttpError(400, 'Copy to temp is only supported for parts, tools, and shipments');
    }

    return c.json(await Images.copyToTemp(entityType, entityId, imageId, c.get('deviceId')));
  },
);

// Add an image to an entity gallery without setting as main
router.post(
  '/entities/:entityType/:entityId/images/:imageId/add',
  requireKnownDevice,
  async (c) => {
    const { entityType, entityId, imageId } = c.req.param();
    if (!entityType) throw new HttpError(400, 'Invalid entityType');
    if (!isValidId(entityId)) throw new HttpError(400, 'Invalid entityId');
    if (!isValidId(imageId)) throw new HttpError(400, 'Invalid imageId');
    if (entityType !== 'part') throw new HttpError(400, 'Gallery add is only for parts');

    return c.json(await Images.addToPartGallery(entityId, imageId, c.get('deviceId')));
  },
);

// Delete a temporary image
router.delete('/uploads/:id', requireKnownDevice, async (c) => {
  const { id } = c.req.param();
  if (!isValidId(id)) throw new HttpError(400, 'Invalid image id');

  await Images.removeTemp(id, c.get('deviceId'));
  return c.json({ success: true, id });
});

// Delete all temporary images
router.delete('/uploads', requireKnownDevice, async (c) => {
  const { count, ids } = await Images.removeAllTemps(c.get('deviceId'));
  return c.json({ success: true, count, ids });
});

// Delete an image from an entity gallery
router.delete('/entities/:entityType/:entityId/images/:imageId', requireKnownDevice, async (c) => {
  const { entityType, entityId, imageId } = c.req.param();
  if (!entityType) throw new HttpError(400, 'Invalid entityType');
  if (!isValidId(entityId)) throw new HttpError(400, 'Invalid entityId');
  if (!isValidId(imageId)) throw new HttpError(400, 'Invalid imageId');
  if (entityType !== 'part' && entityType !== 'shipment') {
    throw new HttpError(400, 'Image delete is only for parts and shipments');
  }

  const next = await Images.removeFromGallery(entityType, entityId, imageId, c.get('deviceId'));
  return c.json({ success: true, id: imageId, entityType, entityId, ...next });
});

router.delete('/entities/:entityType/:entityId/image', requireKnownDevice, async (c) => {
  const { entityType, entityId } = c.req.param();
  if (!entityType) throw new HttpError(400, 'Invalid entityType');
  if (!isValidId(entityId)) throw new HttpError(400, 'Invalid entityId');
  if (!isSingleImageEntityType(entityType)) {
    throw new HttpError(400, 'Single image delete is only for single-image entities');
  }

  const id = await Images.removeSingleImage(entityType, entityId, c.get('deviceId'));
  return c.json({ success: true, id, entityType, entityId, url: '' });
});

export default router;
