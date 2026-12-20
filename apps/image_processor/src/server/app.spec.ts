import sharp from 'sharp';

jest.mock('../logger.js', () => ({
  __esModule: true,
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    http: jest.fn(),
  },
}));
jest.mock('../services/label_service/index.js', () => ({
  __esModule: true,
  default: {
    buildLocationLabel: jest.fn(),
    buildItemLabel: jest.fn(),
    buildJobTravelerPdf: jest.fn(),
  },
}));
// The real module reads the models folder through import.meta, which CommonJS Jest can't load.
jest.mock('../services/background_removal/shared.js', () => ({
  isBackgroundRemovalBackend: (value: unknown) => value === 'birefnet' || value === 'rembg',
}));
jest.mock('../services/background_removal_service.js', () => ({
  removeImageBackground: jest.fn(),
}));
jest.mock('../services/image_auto_align_service.js', () => ({ autoAlignImage: jest.fn() }));
jest.mock('../services/image_auto_crop_service.js', () => ({ autoCropImage: jest.fn() }));
jest.mock('../services/image_rotation_service.js', () => ({ rotateImage: jest.fn() }));

import logger from '../logger.js';
import { removeImageBackground } from '../services/background_removal_service.js';
import { autoAlignImage } from '../services/image_auto_align_service.js';
import { autoCropImage } from '../services/image_auto_crop_service.js';
import { rotateImage } from '../services/image_rotation_service.js';
import LabelPdfService from '../services/label_service/index.js';
import app from './app.js';

const labels = LabelPdfService as unknown as Record<keyof typeof LabelPdfService, jest.Mock>;
const removeBackground = removeImageBackground as jest.Mock;
const autoAlign = autoAlignImage as jest.Mock;
const autoCrop = autoCropImage as jest.Mock;
const rotate = rotateImage as jest.Mock;

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
const MB = 1024 * 1024;

function processed(tag: string) {
  return { buffer: Buffer.from(tag), mimeType: 'image/png', extension: '.png' };
}

function postJson(path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Sends `image` (if given) and text fields as multipart form data. */
function postForm(
  path: string,
  image?: { bytes: Uint8Array | Buffer; type?: string; name?: string },
  fields: Record<string, string> = {},
) {
  const form = new FormData();
  if (image) {
    const blob = new Blob([image.bytes as Uint8Array<ArrayBuffer>], {
      type: image.type ?? 'image/png',
    });
    form.append('image', blob, image.name ?? 'photo.png');
  }
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  return app.request(path, { method: 'POST', body: form });
}

async function png(width: number, height: number) {
  return sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } },
  })
    .png()
    .toBuffer();
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const mock of Object.values(labels)) mock.mockResolvedValue(PDF);
  removeBackground.mockResolvedValue(processed('no-background'));
  autoAlign.mockResolvedValue(processed('aligned'));
  autoCrop.mockResolvedValue(processed('cropped'));
  rotate.mockResolvedValue(processed('rotated'));
});

describe('image processor app', () => {
  it('answers the health check', async () => {
    const response = await app.request('/health');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(logger.http).not.toHaveBeenCalled();
  });

  it('welcomes callers at the API root, with or without a trailing slash', async () => {
    for (const path of ['/api', '/api/']) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ message: 'Welcome to the image processor API' });
    }
  });

  it('answers 404 as JSON for a path it does not have', async () => {
    const response = await app.request('/api/nothing');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found', code: null });
  });

  it('answers 400 for a JSON body that does not parse', async () => {
    const response = await app.request('/api/labels/location', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{loc:',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Request body is not valid JSON', code: null });
  });

  it('answers 413 for a JSON body over 100kb', async () => {
    const response = await postJson('/api/labels/location', { loc: 'x'.repeat(101 * 1024) });
    expect(response.status).toBe(413);
    expect(labels.buildLocationLabel).not.toHaveBeenCalled();
  });
});

describe('labels', () => {
  it('builds a location label', async () => {
    const response = await postJson('/api/labels/location', { loc: 'A1', pos: '3' });

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/pdf');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);
    expect(labels.buildLocationLabel).toHaveBeenCalledWith({ loc: 'A1', pos: '3' });
  });

  it('needs a location and position', async () => {
    const response = await postJson('/api/labels/location', { loc: 'A1' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'loc and pos are required.', code: null });
  });

  it('builds an item label from the fields it knows', async () => {
    const body = {
      identifier: 'T-100',
      description: '1/2 endmill',
      entity: 'tool',
      loc: 'A1',
      pos: '3',
      qrText: 'T-100',
      labelOffsetX: 2,
      extra: 'ignored',
    };

    const response = await postJson('/api/labels/item', body);

    expect(response.status).toBe(200);
    const { extra: _extra, ...expected } = body;
    expect(labels.buildItemLabel).toHaveBeenCalledWith({
      ...expected,
      imageUrl: undefined,
      labelOffsetY: undefined,
    });
  });

  it('needs every required item label field', async () => {
    const response = await postJson('/api/labels/item', { identifier: 'T-100' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'identifier, description, entity, loc, pos, and qrText are required.',
      code: null,
    });
  });

  it('builds a job traveler from trimmed, complete rows', async () => {
    const response = await postJson('/api/labels/job-traveler', {
      jobNumber: 4512,
      barcodeText: ' 4512 ',
      jobDetails: [
        { label: ' Customer ', value: ' Acme ' },
        { label: 'Empty', value: '  ' },
      ],
      shipmentPlan: [
        { shipDate: '2026-12-20', qty: '10' },
        { shipDate: '', qty: '5' },
      ],
      routing: [{ op: '10', operation: 'Mill', department: ' 3 Axis ' }, { op: '' }],
    });

    expect(response.status).toBe(200);
    expect(labels.buildJobTravelerPdf).toHaveBeenCalledWith({
      jobNumber: 4512,
      barcodeText: '4512',
      partImageUrl: undefined,
      jobDetails: [{ label: 'Customer', value: 'Acme' }],
      partDetails: [],
      shipmentPlan: [{ shipDate: '2026-12-20', qty: '10', po: '' }],
      routing: [{ op: '10', operation: 'Mill', department: '3 Axis' }],
      operatorNotes: undefined,
    });
  });

  it.each([
    [
      'no job number',
      { jobDetails: [{ label: 'a', value: 'b' }] },
      'A valid job number is required.',
    ],
    [
      'no job details',
      { jobNumber: 1, jobDetails: [] },
      'At least one job detail row is required.',
    ],
  ])('refuses a job traveler with %s', async (_case, body, error) => {
    const response = await postJson('/api/labels/job-traveler', body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error, code: null });
  });

  it('answers 500 without the details when a label fails to build', async () => {
    labels.buildLocationLabel.mockRejectedValue(new Error('font missing'));

    const response = await postJson('/api/labels/location', { loc: 'A1', pos: '3' });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Internal server error', code: null });
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('font missing'));
  });
});

describe('processing uploads', () => {
  it('answers its own health check', async () => {
    const response = await app.request('/api/process/health');
    expect(await response.json()).toEqual({ ok: true });
  });

  it('needs an image file', async () => {
    const response = await postForm('/api/process/auto-crop', undefined, { stage: '1' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'image file is required', code: null });
  });

  it('refuses a file that is not an image', async () => {
    const response = await postForm('/api/process/auto-crop', {
      bytes: Buffer.from('%PDF'),
      type: 'application/pdf',
      name: 'drawing.pdf',
    });
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({ error: 'Unsupported file type', code: null });
    expect(autoCrop).not.toHaveBeenCalled();
  });

  it.each([
    ['over the size of the whole request', 52 * MB],
    ['over the file size, inside the request limit', 50 * MB + 1],
  ])('refuses an upload %s', async (_case, size) => {
    const response = await postForm('/api/process/auto-crop', { bytes: new Uint8Array(size) });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Image upload too large', code: null });
    expect(autoCrop).not.toHaveBeenCalled();
  });

  it('sends back the processed image', async () => {
    const image = await png(40, 30);

    const response = await postForm('/api/process/auto-crop', { bytes: image });

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('cropped');
    expect(autoCrop).toHaveBeenCalledWith({
      buffer: image,
      filename: 'photo.png',
      mimeType: 'image/png',
    });
  });

  it('removes the background with the backend asked for, and ignores one it does not know', async () => {
    const image = await png(40, 30);

    await postForm('/api/process/remove-background', { bytes: image }, { backend: 'rembg' });
    await postForm('/api/process/remove-background', { bytes: image }, { backend: 'magic' });

    expect(removeBackground).toHaveBeenNthCalledWith(1, expect.anything(), { backend: 'rembg' });
    expect(removeBackground).toHaveBeenNthCalledWith(2, expect.anything(), {
      backend: undefined,
    });
  });

  it('answers 409 with a code when the image is already aligned', async () => {
    autoAlign.mockRejectedValue(new Error('Image is already aligned closely enough (0.2°)'));

    const response = await postForm('/api/process/auto-align', { bytes: await png(40, 30) });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'Image is already aligned closely enough',
      code: 'already_aligned',
    });
  });

  it('rotates clockwise or counter-clockwise only', async () => {
    const image = await png(40, 30);

    const bad = await postForm('/api/process/rotate', { bytes: image }, { direction: 'up' });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'direction must be cw or ccw', code: null });

    const ok = await postForm('/api/process/rotate', { bytes: image }, { direction: 'ccw' });
    expect(ok.status).toBe(200);
    expect(rotate).toHaveBeenCalledWith(expect.objectContaining({ buffer: image }), -90);
  });

  describe('the stack', () => {
    it('needs a stage of 1, 2 or 3', async () => {
      const response = await postForm('/api/process/process-stack', { bytes: await png(4, 4) });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'stage must be 1, 2, or 3', code: null });
    });

    it('runs every step up to the stage asked for', async () => {
      const response = await postForm(
        '/api/process/process-stack',
        { bytes: await png(4, 4) },
        { stage: '3', backend: 'birefnet' },
      );

      expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('cropped');
      expect(removeBackground).toHaveBeenCalledWith(expect.anything(), { backend: 'birefnet' });
      expect(autoAlign.mock.calls[0][0].buffer.toString()).toBe('no-background');
      expect(autoCrop.mock.calls[0][0].buffer.toString()).toBe('aligned');
    });

    it('carries on past an image that is already aligned', async () => {
      autoAlign.mockRejectedValue(new Error('already aligned closely enough'));

      const response = await postForm(
        '/api/process/process-stack',
        { bytes: await png(4, 4) },
        { stage: '2' },
      );

      expect(response.status).toBe(200);
      expect(Buffer.from(await response.arrayBuffer()).toString()).toBe('no-background');
      expect(autoCrop).not.toHaveBeenCalled();
    });
  });

  describe('normalize', () => {
    it('sends a small image back as it came', async () => {
      const image = await png(40, 30);

      const response = await postForm('/api/process/normalize', { bytes: image });

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/png');
      expect(Buffer.from(await response.arrayBuffer())).toEqual(image);
    });

    it('shrinks an image larger than 1920x1080 to fit', async () => {
      const response = await postForm('/api/process/normalize', { bytes: await png(3840, 1080) });

      const { width, height } = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
      expect([width, height]).toEqual([1920, 540]);
    });

    it('turns a gif into a png', async () => {
      const gif = await sharp({
        create: { width: 8, height: 8, channels: 3, background: '#000' },
      })
        .gif()
        .toBuffer();

      const response = await postForm('/api/process/normalize', {
        bytes: gif,
        type: 'image/gif',
        name: 'spin.gif',
      });

      expect(response.headers.get('Content-Type')).toBe('image/png');
    });
  });
});
