/// <reference types="jest" />

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jest } from '@jest/globals';

const jestWithEsmMocks = jest as typeof jest & {
  unstable_mockModule: (
    moduleName: string,
    moduleFactory: () => Record<string, unknown>,
  ) => typeof jest;
};

// biome-ignore lint/suspicious/noExplicitAny: the mocks stand in for services of every shape.
type Mock = jest.Mock<Promise<any>, any[]>;

/** A service's default export with each named function mocked. */
function service<const Name extends string>(...names: Name[]): Record<Name, Mock> {
  return Object.fromEntries(names.map((name) => [name, jest.fn()])) as Record<Name, Mock>;
}

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-app-server-test-'));
const imageDir = path.join(dataDir, 'images');
const documentDir = path.join(dataDir, 'documents');
const tempDir = path.join(imageDir, 'temp');
fs.mkdirSync(tempDir, { recursive: true });
fs.mkdirSync(documentDir, { recursive: true });

const Devices = service(
  'findDeviceById',
  'findDeviceByDbId',
  'findByIp',
  'updateDevice',
  'listDevices',
  'updateDeviceSettings',
  'addDevice',
);
const Customers = service('list', 'create', 'update', 'findById');
const Tools = service(
  'list',
  'findById',
  'findByScanCode',
  'pick',
  'stock',
  'create',
  'update',
  'getReorders',
  'getToolLocations',
  'getToolPositions',
);
const Parts = service(
  'list',
  'findById',
  'stock',
  'update',
  'create',
  'listAssemblyImages',
  'ensureRoutingOperationIds',
  'migratePartRoutingFromCycleTimes',
  'refreshAllStoredDerivedProperties',
);
const PartNotes = service('listByPart', 'findById', 'create', 'update', 'remove');
const Reports = service('list', 'create', 'update', 'remove');
const People = service('list', 'create', 'update', 'remove');
const Images = service('create', 'findById', 'listTemps', 'listByEntity', 'remove', 'update');
const Documents = service('create', 'findById', 'listByEntity', 'remove');
const Printers = service('list', 'findById', 'create', 'update');
const Reviews = service('list', 'counts', 'listWarnings', 'raiseDeviceReview', 'closeDeviceReview');
const Mail = service('reorders', 'rfq', 'jobReport');
const buildPhotoPdf = jest.fn();
const printPdf = jest.fn();

const mocks: Record<string, Record<string, unknown>> = {
  '../../database/lib/device/device_service.js': Devices,
  '../../database/lib/customer/customer_service.js': Customers,
  '../../database/lib/tool/tool_service.js': Tools,
  '../../database/lib/part/part_service.js': Parts,
  '../../database/lib/part_note/part_note_service.js': PartNotes,
  '../../database/lib/report/report_service.js': Reports,
  '../../database/lib/presence_person/presence_person_service.js': People,
  '../../database/lib/image/image_service.js': Images,
  '../../database/lib/document/document_service.js': Documents,
  '../../database/lib/printer/printer_service.js': Printers,
  '../../database/lib/review/review_service.js': Reviews,
  '../../services/smtp_service.js': Mail,
};
for (const [modulePath, defaultExport] of Object.entries(mocks)) {
  jestWithEsmMocks.unstable_mockModule(modulePath, () => ({
    default: defaultExport,
    ...defaultExport,
  }));
}
jestWithEsmMocks.unstable_mockModule('../../services/photo_print_service.js', () => ({
  MAX_CAPTION_LENGTH: 80,
  MAX_TIMESTAMP_LENGTH: 40,
  UnsupportedImageError: class UnsupportedImageError extends Error {},
  buildPhotoPdf,
}));
jestWithEsmMocks.unstable_mockModule('../../services/ipp_service.js', () => ({
  IppError: class IppError extends Error {},
  printPdf,
}));
jestWithEsmMocks.unstable_mockModule('../../directories.js', () => ({
  imageDir,
  documentDir,
  tempDir,
}));
jestWithEsmMocks.unstable_mockModule('../../logger.js', () => ({
  default: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    http: jest.fn(),
    // Read by honoLogger, which colours its lines for a console.
    transports: [],
  },
}));

const { default: app } = await import('../app.js');

const DEVICE_ID = 'c0ffee00-client-device-id';
const DEVICE_DB_ID = '6a8d052c729b2de8da450a2c';
const PART_ID = '507f1f77bcf86cd799439011';
const MB = 1024 * 1024;

function storedDevice(fields: Record<string, unknown> = {}) {
  return {
    _id: { toString: () => DEVICE_DB_ID },
    deviceId: DEVICE_ID,
    displayName: 'Dave-PC',
    approved: true,
    blocked: false,
    isAdmin: false,
    canReview: false,
    lastSeenAt: new Date(),
    lastIp: null,
    lastUserAgent: null,
    ...fields,
  };
}

type RequestOptions = {
  method?: string;
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Send as a registered device (the default), or `false` to send no X-Device-Id. */
  device?: false;
};

function send(urlPath: string, options: RequestOptions = {}) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.device !== false) headers['x-device-id'] = DEVICE_ID;
  if (options.json !== undefined) headers['content-type'] = 'application/json';
  return app.request(urlPath, {
    method: options.method ?? 'GET',
    headers,
    body: options.json !== undefined ? JSON.stringify(options.json) : options.body,
  });
}

function form(
  fields: Record<string, string>,
  file?: { field: string; bytes: Uint8Array; name: string; type: string },
) {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, value);
  if (file) {
    data.append(
      file.field,
      new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.type }),
      file.name,
    );
  }
  return data;
}

beforeEach(() => {
  for (const group of [...Object.values(mocks), { buildPhotoPdf, printPdf }]) {
    for (const fn of Object.values(group)) (fn as Mock).mockReset();
  }
  Devices.findDeviceById.mockResolvedValue(storedDevice());
});

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('the app', () => {
  it('answers the health check', async () => {
    const response = await send('/health', { device: false });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('welcomes callers at the API root, with or without a trailing slash', async () => {
    for (const urlPath of ['/api', '/api/']) {
      expect(await (await send(urlPath)).json()).toEqual({ message: 'Welcome to the API' });
    }
  });

  it('sends its version as text', async () => {
    const response = await send('/api/version');
    expect(response.headers.get('content-type')).toMatch(/^text\/html/);
    expect(await response.text()).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers 404 as JSON for a path it does not have', async () => {
    const response = await send('/api/nothing');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
  });

  it('answers 400 for a JSON body that does not parse, and 413 for one over 100kb', async () => {
    const bad = await send('/api/customers', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{name:',
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'Malformed JSON in request body' });

    const large = await send('/api/customers', {
      method: 'POST',
      json: { customer: { name: 'x'.repeat(101 * 1024) } },
    });
    expect(large.status).toBe(413);
    expect(Customers.create).not.toHaveBeenCalled();
  });
});

describe('known devices', () => {
  it('needs the X-Device-Id header to change anything', async () => {
    const response = await send('/api/customers', {
      method: 'POST',
      json: { customer: { name: 'Acme' } },
      device: false,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'missing_device_id',
      message: 'Missing X-Device-Id header.',
    });
  });

  it('refuses data that does not fit the schema', async () => {
    const response = await send('/api/customers', {
      method: 'POST',
      json: { customer: { name: 'Acme', extra: true } },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'Invalid customer data provided.' });
  });

  it('saves trimmed data as the device that sent it', async () => {
    Customers.create.mockResolvedValue({ _id: PART_ID, name: 'Acme' });

    const response = await send('/api/customers', {
      method: 'POST',
      json: { customer: { name: '  Acme  ' } },
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ _id: PART_ID, name: 'Acme' });
    expect(Customers.create).toHaveBeenCalledWith({ name: 'Acme' }, DEVICE_DB_ID);
  });

  it('lets only an admin manage the people the shop map looks for', async () => {
    const response = await send(`/api/presence/people/${PART_ID}`, { method: 'DELETE' });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Forbidden: admin access required.' });
    expect(People.remove).not.toHaveBeenCalled();
  });
});

describe('request validation', () => {
  it('trims the strings a route validates, ids included', async () => {
    Tools.stock.mockResolvedValue({ status: 200, tool: { _id: PART_ID } });

    const response = await send('/api/tools/stock', {
      method: 'PUT',
      json: { id: `  ${PART_ID}\n`, amount: -2 },
    });

    expect(response.status).toBe(200);
    expect(Tools.stock).toHaveBeenCalledWith(PART_ID, -2, DEVICE_DB_ID);
  });

  it('counts a field of only spaces as missing', async () => {
    const response = await send('/api/print/location', {
      method: 'POST',
      json: { loc: '   ', pos: 'A1' },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'loc and pos are required.' });
  });

  it('checks the ids in the path before the body', async () => {
    const note = (partId: string, noteId: string, json: unknown) =>
      send(`/api/parts/${partId}/notes/${noteId}`, { method: 'PUT', json });

    const badPart = await note('not-an-id', 'nor-this', {});
    expect(await badPart.json()).toEqual({ error: 'Invalid part id' });

    const badNote = await note(PART_ID, 'not-an-id', {});
    expect(await badNote.json()).toEqual({ error: 'Invalid note id' });

    const badBody = await note(PART_ID, PART_ID, { text: ' ', priority: 'default' });
    expect(badBody.status).toBe(400);
    expect(await badBody.json()).toEqual({ error: 'Invalid note data.' });
    expect(PartNotes.update).not.toHaveBeenCalled();
  });

  it('checks the query against the route schema', async () => {
    Devices.findDeviceById.mockResolvedValue(storedDevice({ canReview: true }));

    const response = await send('/api/reviews?status=later');

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'status is open or closed.' });
    expect(Reviews.list).not.toHaveBeenCalled();
  });

  it('refuses every change to a non-admin before it looks at the kind', async () => {
    const every = await send('/api/audits/feed', {
      method: 'POST',
      json: { every: true, kind: 'nope' },
    });
    expect(every.status).toBe(403);

    const kind = await send('/api/audits/feed', { method: 'POST', json: { kind: 'nope' } });
    expect(kind.status).toBe(400);
    expect(await kind.json()).toEqual({ error: 'Unknown kind.' });
  });
});

describe('statuses and response shapes', () => {
  it('answers with the status the stock service gives', async () => {
    Tools.pick.mockResolvedValue({ status: 404, tool: null });

    const response = await send('/api/tools/pick', { method: 'PUT', json: { scanCode: 'T-1' } });

    expect(response.status).toBe(404);
    expect(await response.json()).toBeNull();
  });

  it('reads a key given more than once in the query as a list', async () => {
    Tools.list.mockResolvedValue({ items: [], total: 0 });

    await send('/api/tools?hiddenToolTypes=drill&hiddenToolTypes=tap&limit=25');

    expect(Tools.list).toHaveBeenCalledWith(
      expect.objectContaining({ hiddenToolTypes: ['drill', 'tap'], limit: 25, order: 'asc' }),
    );
  });

  it('finds a part at both of its paths', async () => {
    Parts.findById.mockResolvedValue({ _id: PART_ID, part: 'BK-100' });

    for (const urlPath of [`/api/parts/${PART_ID}`, `/api/parts/info/${PART_ID}`]) {
      const response = await send(urlPath);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ _id: PART_ID, part: 'BK-100' });
    }

    const invalid = await send('/api/parts/not-an-id');
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ error: 'Invalid part id' });
  });

  it('answers 204 with no body, or 404 with the error', async () => {
    Reports.remove.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const removed = await send(`/api/reports/${PART_ID}`, { method: 'DELETE' });
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe('');

    const missing = await send(`/api/reports/${PART_ID}`, { method: 'DELETE' });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Report recipient not found.' });
  });

  it('answers a bare 404 as Express did when an admin removes no one', async () => {
    Devices.findDeviceById.mockResolvedValue(storedDevice({ isAdmin: true }));
    People.remove.mockResolvedValue(false);

    const response = await send(`/api/presence/people/${PART_ID}`, { method: 'DELETE' });

    expect(response.status).toBe(404);
    expect(await response.text()).toBe('Not Found');
  });

  it('sends job report mail for a known period only', async () => {
    const bad = await send('/api/mail/job-reports/monthly');
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ message: 'Invalid job report period.' });

    const badDate = await send('/api/mail/job-reports/daily?date=12/01/2026');
    expect(await badDate.json()).toEqual({ message: 'Invalid report date.' });

    const ok = await send('/api/mail/job-reports/daily?date=2026-12-01');
    expect(ok.status).toBe(204);
    expect(Mail.jobReport).toHaveBeenCalledWith('daily', '2026-12-01');
  });

  it('emails a supplier RFQ from the reorder email link and answers with a page', async () => {
    const bad = await send('/api/mail/rfq/not-an-id?to=buyer@example.com');
    expect(bad.status).toBe(400);
    expect(Mail.rfq).not.toHaveBeenCalled();

    Mail.rfq.mockResolvedValueOnce({ result: 'not-recipient' });
    const stranger = await send(`/api/mail/rfq/${PART_ID}?to=someone@example.com`);
    expect(stranger.status).toBe(403);

    Mail.rfq.mockResolvedValueOnce({ result: 'sent', supplier: 'Blackhawk' });
    const ok = await send(`/api/mail/rfq/${PART_ID}?to=buyer@example.com`);
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('The Blackhawk RFQ was emailed to buyer@example.com.');
    expect(Mail.rfq).toHaveBeenLastCalledWith(PART_ID, 'buyer@example.com');
  });

  it('keeps a 404 thrown inside a handler that wraps its failures', async () => {
    Parts.findById.mockResolvedValue(null);

    const response = await send(`/api/parts/${PART_ID}/notes`, {
      method: 'POST',
      json: { text: 'Deburr', priority: 'default' },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Part not found' });
  });

  it('hides the details of a failure in a handler that wraps them', async () => {
    Parts.findById.mockRejectedValue(new Error('connection reset'));

    const response = await send(`/api/parts/${PART_ID}/notes`, {
      method: 'POST',
      json: { text: 'Deburr', priority: 'default' },
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Internal server error' });
  });

  it('sends a QR code as an SVG that is not cached', async () => {
    const response = await send('/api/downloads/photo/qr.svg', {
      device: false,
      headers: { host: 'shop.local:3000' },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/svg+xml');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(await response.text()).toContain('<svg');
  });
});

describe('the review queue', () => {
  it('is for reviewers only', async () => {
    const anonymous = await send('/api/reviews', { device: false });
    expect(anonymous.status).toBe(400);

    const notReviewer = await send('/api/reviews/count');
    expect(notReviewer.status).toBe(403);
    expect(await notReviewer.json()).toEqual({ error: 'Forbidden: review access required.' });
  });

  it('lists open reviews for a reviewer', async () => {
    Devices.findDeviceById.mockResolvedValue(storedDevice({ canReview: true }));
    Reviews.list.mockResolvedValue([{ _id: 'r1' }]);

    const response = await send('/api/reviews');

    expect(await response.json()).toEqual([{ _id: 'r1' }]);
    expect(Reviews.list).toHaveBeenCalledWith('open', false);
  });
});

describe('uploads', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it('keeps an uploaded image in the temp folder', async () => {
    Images.create.mockImplementation(async (fields) => ({
      _id: 'i1',
      createdAt: new Date('2026-12-19T12:00:00Z'),
      ...(fields as object),
    }));

    const response = await send('/api/images/uploads/file', {
      method: 'POST',
      body: form({}, { field: 'image', bytes: png, name: 'Photo.PNG', type: 'image/png' }),
    });

    expect(response.status).toBe(200);
    const [fields, deviceId] = Images.create.mock.calls[0] as [{ relPath: string }, string];
    expect(deviceId).toBe(DEVICE_DB_ID);
    expect(fields).toEqual(
      expect.objectContaining({ mimeType: 'image/png', status: 'temp', entityType: null }),
    );
    expect(fields.relPath).toMatch(/^temp\/[0-9a-f-]{36}\.png$/);
    expect(fs.readFileSync(path.join(imageDir, fields.relPath))).toEqual(Buffer.from(png));
    expect(await response.json()).toEqual({
      id: 'i1',
      url: `/images/${fields.relPath}`,
      createdAt: '2026-12-19T12:00:00.000Z',
      isMain: false,
    });
  });

  it('needs a file', async () => {
    const response = await send('/api/images/uploads/file', { method: 'POST', body: form({}) });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'No file uploaded' });
  });

  it('refuses an image over 50 MB', async () => {
    const response = await send('/api/images/uploads/file', {
      method: 'POST',
      body: form(
        {},
        { field: 'image', bytes: new Uint8Array(50 * MB + 1), name: 'a.png', type: 'image/png' },
      ),
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: 'Image upload too large' });
    expect(Images.create).not.toHaveBeenCalled();
  });

  it('files a part document under the part', async () => {
    Parts.findById.mockResolvedValue({ _id: PART_ID, customer: 'c1', documentIds: [] });
    Documents.create.mockImplementation(async (fields) => ({
      toObject: () => ({ _id: 'd1', ...(fields as object) }),
      _id: 'd1',
    }));

    const response = await send(`/api/documents/entities/part/${PART_ID}/upload`, {
      method: 'POST',
      body: form(
        {},
        { field: 'document', bytes: png, name: 'Drawing.PDF', type: 'application/pdf' },
      ),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { url: string; originalName: string; size: number };
    expect(body.url).toMatch(new RegExp(`^/documents/parts/${PART_ID}/[0-9a-f-]{36}\\.pdf$`));
    expect(body).toEqual(expect.objectContaining({ originalName: 'Drawing.PDF', size: 8 }));
    expect(Parts.update).toHaveBeenCalledWith(
      expect.objectContaining({ documentIds: ['d1'] }),
      DEVICE_DB_ID,
    );
  });

  it('prints a photo with the fields sent beside it', async () => {
    Printers.findById.mockResolvedValue({ name: 'Office', hostname: 'office.local' });
    buildPhotoPdf.mockResolvedValue(Buffer.from('%PDF'));
    printPdf.mockResolvedValue({ jobId: 42 });

    const response = await send(`/api/printers/${PART_ID}/print`, {
      method: 'POST',
      body: form(
        { caption: ' Bracket ', timestamp: '2026-12-19 08:15' },
        { field: 'image', bytes: png, name: 'p.png', type: 'image/png' },
      ),
    });

    expect(await response.json()).toEqual({ printer: 'Office', jobId: 42 });
    expect(buildPhotoPdf).toHaveBeenCalledWith({
      image: Buffer.from(png),
      caption: 'Bracket',
      timestamp: '2026-12-19 08:15',
    });
  });
});

describe('static files', () => {
  beforeAll(() => {
    fs.mkdirSync(path.join(imageDir, 'parts'), { recursive: true });
    fs.writeFileSync(path.join(imageDir, 'parts', 'a.png'), 'png bytes');
    fs.writeFileSync(path.join(imageDir, '.hidden'), 'secret');
  });

  it('serves a file with the caching headers express.static sent', async () => {
    const response = await send('/images/parts/a.png', { device: false });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe('public, max-age=0');
    expect(response.headers.get('etag')).toMatch(/^W\/"9-[0-9a-f]+"$/);
    expect(response.headers.get('last-modified')).toBeTruthy();
    expect(await response.text()).toBe('png bytes');
  });

  it('answers 304 when the browser has the file already', async () => {
    const first = await send('/images/parts/a.png', { device: false });
    const etag = first.headers.get('etag') as string;

    const again = await send('/images/parts/a.png', {
      device: false,
      headers: { 'if-none-match': etag },
    });

    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(etag);
    expect(await again.text()).toBe('');
  });

  it('serves part of a file for a range', async () => {
    const response = await send('/images/parts/a.png', {
      device: false,
      headers: { range: 'bytes=0-2' },
    });
    expect(response.status).toBe(206);
    expect(await response.text()).toBe('png');
  });

  it('does not serve dotfiles or files that are not there', async () => {
    expect((await send('/images/.hidden', { device: false })).status).toBe(404);
    expect((await send('/images/parts/missing.png', { device: false })).status).toBe(404);
    expect((await send('/images/../../etc/passwd', { device: false })).status).toBe(404);
  });
});

describe('the MCP endpoint', () => {
  it('only takes POST', async () => {
    const response = await send('/mcp');
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    expect(await response.json()).toEqual({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed.' },
      id: null,
    });
  });

  it('needs a known device', async () => {
    const response = await send('/mcp', { method: 'POST', json: {}, device: false });
    expect(response.status).toBe(400);
  });

  it('answers an initialize request', async () => {
    const response = await send('/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream' },
      json: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'test', version: '1.0.0' },
        },
      },
    });

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('"serverInfo":{"name":"shop-app"');
    expect(text).toContain('Tools for the machine shop');
  });
});

describe('metrics', () => {
  it('labels requests by the route that answered them', async () => {
    Parts.findById.mockResolvedValue({ _id: PART_ID });
    await send(`/api/parts/${PART_ID}`);

    const metrics = await (await send('/metrics', { device: false })).text();

    expect(metrics).toMatch(
      /shop_app_server_http_requests_total\{[^}]*route="\/api\/parts\/:id"[^}]*status="200"/,
    );
    expect(metrics).not.toContain(PART_ID);
  });
});
