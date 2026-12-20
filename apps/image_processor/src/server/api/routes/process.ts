import path from 'node:path';
import { HttpError } from '@repo/utilities/errors';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import sharp from 'sharp';
import { isBackgroundRemovalBackend } from '../../../services/background_removal/shared.js';
import { removeImageBackground } from '../../../services/background_removal_service.js';
import { autoAlignImage } from '../../../services/image_auto_align_service.js';
import { autoCropImage } from '../../../services/image_auto_crop_service.js';
import type { InputImage, ProcessedImage } from '../../../services/image_processing_types.js';
import { rotateImage } from '../../../services/image_rotation_service.js';
import type { AppEnv } from '../../request.js';

const router = new Hono<AppEnv>({ strict: false });
const DEFAULT_MAX_UPLOAD_FILE_SIZE_BYTES = 15 * 1024 * 1024;
const MAX_ACCEPTED_UPLOAD_FILE_SIZE_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_WIDTH = 1920;
const MAX_IMAGE_HEIGHT = 1080;
const supportedUploadMimeTypes = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
]);
/** Room in a multipart body for the boundaries, part headers and text fields around the image. */
const MULTIPART_OVERHEAD_BYTES = 1024 * 1024;

function uploadTooLarge(): HttpError {
  return new HttpError(413, 'Image upload too large', { expose: true });
}

/** Refuses an upload before reading it when it can't fit an image of the accepted size. */
const uploadLimit = bodyLimit({
  maxSize: MAX_ACCEPTED_UPLOAD_FILE_SIZE_BYTES + MULTIPART_OVERHEAD_BYTES,
  onError: () => {
    throw uploadTooLarge();
  },
});

type Upload = {
  /** The file sent in the `image` field, if one was. */
  file: File | undefined;
  /** The text fields sent beside it. */
  fields: Record<string, unknown>;
};

/** Reads a multipart upload with its image in the `image` field. */
async function readUpload(c: Context<AppEnv>): Promise<Upload> {
  const fields = await c.req.parseBody();
  const image = fields.image;
  const file = image instanceof File ? image : undefined;
  if (file && file.size > MAX_ACCEPTED_UPLOAD_FILE_SIZE_BYTES) throw uploadTooLarge();
  if (file && !supportedUploadMimeTypes.has(file.type)) {
    throw new HttpError(415, 'Unsupported file type', { expose: true });
  }

  return { file, fields };
}

function getMimeTypeForSharpFormat(format: string | undefined): string | null {
  if (format === 'jpeg') return 'image/jpeg';
  if (format === 'png') return 'image/png';
  if (format === 'webp') return 'image/webp';
  if (format === 'gif') return 'image/gif';
  return null;
}

function shouldResizeUploadedImage(
  fileSize: number,
  width: number | undefined,
  height: number | undefined,
) {
  return (
    fileSize > DEFAULT_MAX_UPLOAD_FILE_SIZE_BYTES ||
    (typeof width === 'number' && width > MAX_IMAGE_WIDTH) ||
    (typeof height === 'number' && height > MAX_IMAGE_HEIGHT)
  );
}

async function normalizeUploadedImage(
  buffer: Buffer,
  format: string | undefined,
  filename: string,
  mimeType: string,
  width: number | undefined,
  height: number | undefined,
  fileSize: number,
): Promise<InputImage> {
  const parsedName = path.parse(filename);

  if (
    format === 'gif' ||
    mimeType === 'image/gif' ||
    path.extname(filename).toLowerCase() === '.gif'
  ) {
    let transformer = sharp(buffer, { animated: true, failOn: 'none', pages: 1 });

    if (shouldResizeUploadedImage(fileSize, width, height)) {
      transformer = transformer.resize({
        width: MAX_IMAGE_WIDTH,
        height: MAX_IMAGE_HEIGHT,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    return {
      buffer: await transformer.png().toBuffer(),
      filename: `${parsedName.name || 'image'}.png`,
      mimeType: 'image/png',
    };
  }

  if (!shouldResizeUploadedImage(fileSize, width, height)) {
    return {
      buffer,
      filename,
      mimeType,
    };
  }

  const outputFormat = format === 'jpeg' || format === 'png' || format === 'webp' ? format : 'png';
  let transformer = sharp(buffer, { failOn: 'none' }).rotate().resize({
    width: MAX_IMAGE_WIDTH,
    height: MAX_IMAGE_HEIGHT,
    fit: 'inside',
    withoutEnlargement: true,
  });

  if (outputFormat === 'jpeg') {
    transformer = transformer.jpeg({ quality: 85 });
  } else if (outputFormat === 'png') {
    transformer = transformer.png();
  } else if (outputFormat === 'webp') {
    transformer = transformer.webp({ quality: 85 });
  }

  const normalizedBuffer = await transformer.toBuffer();
  const normalizedMimeType = getMimeTypeForSharpFormat(outputFormat) || mimeType;
  const normalizedExtension = outputFormat === 'jpeg' ? '.jpg' : `.${outputFormat}`;

  return {
    buffer: normalizedBuffer,
    filename: `${parsedName.name || 'image'}${normalizedExtension}`,
    mimeType: normalizedMimeType,
  };
}

async function getUploadedImage(file: File | undefined): Promise<InputImage> {
  if (!file) {
    throw new HttpError(400, 'image file is required');
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  try {
    const metadata = await sharp(buffer, { animated: true, failOn: 'none' }).metadata();
    return normalizeUploadedImage(
      buffer,
      metadata.format,
      file.name,
      getMimeTypeForSharpFormat(metadata.format) || file.type,
      metadata.width,
      metadata.height,
      file.size,
    );
  } catch {
    return {
      buffer,
      filename: file.name,
      mimeType: file.type,
    };
  }
}

function isSkippableAutoAlignError(error: unknown): boolean {
  return error instanceof Error && error.message.includes('already aligned closely enough');
}

function sendImage(buffer: Buffer, mimeType: string): Response {
  return new Response(buffer as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: { 'Content-Type': mimeType },
  });
}

function sendProcessedImage(processed: ProcessedImage): Response {
  return sendImage(processed.buffer, processed.mimeType);
}

function requestedBackend(fields: Upload['fields']) {
  const { backend } = fields;
  return typeof backend === 'string' && isBackgroundRemovalBackend(backend) ? backend : undefined;
}

router.get('/health', (c) => c.json({ ok: true }));

router.post('/remove-background', uploadLimit, async (c) => {
  const { file, fields } = await readUpload(c);
  const image = await getUploadedImage(file);
  const processed = await removeImageBackground(image, {
    backend: requestedBackend(fields),
  });

  return sendProcessedImage(processed);
});

router.post('/auto-crop', uploadLimit, async (c) => {
  const { file } = await readUpload(c);
  return sendProcessedImage(await autoCropImage(await getUploadedImage(file)));
});

router.post('/auto-align', uploadLimit, async (c) => {
  const { file } = await readUpload(c);
  const image = await getUploadedImage(file);
  try {
    return sendProcessedImage(await autoAlignImage(image));
  } catch (error) {
    if (isSkippableAutoAlignError(error)) {
      throw new HttpError(409, 'Image is already aligned closely enough', {
        cause: error instanceof Error ? error : undefined,
        code: 'already_aligned',
        expose: true,
      });
    }

    throw error;
  }
});

router.post('/process-stack', uploadLimit, async (c) => {
  const { file, fields } = await readUpload(c);
  const image = await getUploadedImage(file);
  const requestedStage = Number(fields.stage ?? 0);
  if (![1, 2, 3].includes(requestedStage)) {
    throw new HttpError(400, 'stage must be 1, 2, or 3');
  }

  let processed = await removeImageBackground(image, {
    backend: requestedBackend(fields),
  });

  if (requestedStage >= 2) {
    try {
      processed = await autoAlignImage({
        buffer: processed.buffer,
        filename: image.filename,
        mimeType: processed.mimeType,
      });
    } catch (error) {
      if (!isSkippableAutoAlignError(error)) throw error;
    }
  }

  if (requestedStage >= 3) {
    processed = await autoCropImage({
      buffer: processed.buffer,
      filename: image.filename,
      mimeType: processed.mimeType,
    });
  }

  return sendProcessedImage(processed);
});

router.post('/rotate', uploadLimit, async (c) => {
  const { file, fields } = await readUpload(c);
  const direction = fields.direction;
  if (direction !== 'cw' && direction !== 'ccw') {
    throw new HttpError(400, 'direction must be cw or ccw');
  }

  const processed = await rotateImage(await getUploadedImage(file), direction === 'cw' ? 90 : -90);
  return sendProcessedImage(processed);
});

// Applies only the upload-size/dimension normalization every other route
// already gets via getUploadedImage, without any AI processing. Used to
// shrink oversized images (e.g. shipment photos) that never go through
// remove-background/auto-crop/auto-align/process-stack.
router.post('/normalize', uploadLimit, async (c) => {
  const { file } = await readUpload(c);
  const image = await getUploadedImage(file);
  return sendImage(image.buffer, image.mimeType || 'application/octet-stream');
});

export default router;
