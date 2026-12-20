import { Types } from 'mongoose';
import { emit } from '../../../server/sockets.js';
import { getEntityIdOrNull } from '../../../utilities/entities.js';
import escapeRegExp from '../../../utilities/escapeRegExp.js';
import type { CustomerDoc } from '../customer/customer_model.js';
import type { StoredDocumentDoc } from '../document/document_model.js';
import type { ImageDoc } from '../image/image_model.js';
import type { JobDoc } from '../job/job_model.js';
import type { MaterialDoc } from '../material/material_model.js';
import type { PartDoc } from '../part/part_model.js';
import PartModel from '../part/part_model.js';
import type { PartNoteDoc } from '../part_note/part_note_model.js';
import type { EmailReportDoc } from '../report/report_model.js';
import type { ShipmentDoc } from '../shipment/shipment_model.js';
import type { ShipperDoc } from '../shipper/shipper_model.js';
import type { SupplierDoc } from '../supplier/supplier_model.js';
import type { ToolDoc, ToolPopulatedDoc } from '../tool/tool_model.js';
import ToolModel from '../tool/tool_model.js';
import type { VendorDoc } from '../vendor/vendor_model.js';
import Audit from './audit_model.js';

const hiddenAuditTypes = new Set<Audit['type']>(['image', 'document']);
const auditBucketMs = 5 * 60 * 1000;

type ActivityAudit = Pick<Audit, '_id' | 'type' | 'timestamp' | 'device' | 'old' | 'new'> & {
  mergedCount?: number;
};
type OpenAuditBucket = {
  startTimeMs: number;
  audit: ActivityAudit;
};
type ActivityAuditPage = {
  items: ActivityAudit[];
  hasMore: boolean;
};

type ToolStockChangeAudit = {
  _id: Types.ObjectId;
  timestamp: Date;
};

function normalizeAuditPayload(doc: unknown): unknown | null {
  if (!doc) return null;

  if (typeof doc === 'object' && doc !== null && 'toObject' in doc) {
    const maybeDoc = doc as {
      toObject?: (options?: { depopulate?: boolean }) => unknown;
    };
    if (typeof maybeDoc.toObject === 'function') {
      return maybeDoc.toObject({ depopulate: true });
    }
  }

  return doc;
}

function normalizeJobAuditRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function getJobAuditPartId(value: unknown): string | null {
  const record = normalizeJobAuditRecord(value);
  if (!record) return null;
  return getEntityIdOrNull(record.part);
}

function enrichJobAuditRecordWithPartImage(
  value: unknown,
  partImageById: Map<string, string>,
): unknown {
  const record = normalizeJobAuditRecord(value);
  if (!record) return value;

  const existingPartImage = record.partImage;
  if (typeof existingPartImage === 'string' && existingPartImage.trim()) {
    return value;
  }

  const partId = getJobAuditPartId(record);
  if (!partId) return value;

  return {
    ...record,
    partImage: partImageById.get(partId) ?? null,
  };
}

async function enrichJobAuditsWithPartImages(audits: ActivityAudit[]): Promise<ActivityAudit[]> {
  const partIds = Array.from(
    new Set(
      audits.flatMap((audit) => [getJobAuditPartId(audit.old), getJobAuditPartId(audit.new)]),
    ),
  ).filter((partId): partId is string => Boolean(partId));

  if (!partIds.length) return audits;

  const parts = await PartModel.find({ _id: { $in: partIds } }, 'img').lean<
    Array<{ _id: Types.ObjectId; img?: string | null }>
  >();

  const partImageById = new Map(
    parts
      .filter((part) => typeof part.img === 'string' && part.img.trim())
      .map((part) => [part._id.toString(), (part.img as string).trim()]),
  );

  return audits.map((audit) => ({
    ...audit,
    old: enrichJobAuditRecordWithPartImage(audit.old, partImageById),
    new: enrichJobAuditRecordWithPartImage(audit.new, partImageById),
  }));
}

function getAuditDeviceId(device: Audit['device'] | string | null | undefined): string {
  if (!device) return 'unknown-device';
  if (typeof device === 'string') return device;
  return device._id || 'unknown-device';
}

function getAuditItemId(audit: Pick<Audit, 'old' | 'new'>): string | null {
  const itemId = audit.new?._id ?? audit.old?._id;
  if (!itemId) return null;
  return String(itemId);
}

function mergeActivityAudits(audits: ActivityAudit[]): ActivityAudit[] {
  const openBuckets = new Map<string, OpenAuditBucket>();
  const mergedAudits: ActivityAudit[] = [];

  for (const audit of [...audits].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  )) {
    const itemId = getAuditItemId(audit);
    if (!itemId) {
      mergedAudits.push(audit);
      continue;
    }

    const key = `${audit.type}:${itemId}:${getAuditDeviceId(audit.device)}`;
    const existing = openBuckets.get(key);
    const auditTimeMs = new Date(audit.timestamp).getTime();

    if (!existing || auditTimeMs - existing.startTimeMs > auditBucketMs) {
      if (existing) mergedAudits.push(existing.audit);
      openBuckets.set(key, {
        startTimeMs: auditTimeMs,
        audit: { ...audit, mergedCount: 1 },
      });
      continue;
    }

    existing.audit = {
      ...existing.audit,
      _id: audit._id,
      timestamp: audit.timestamp,
      new: audit.new,
      mergedCount: (existing.audit.mergedCount ?? 1) + 1,
    };
  }

  for (const bucket of openBuckets.values()) {
    mergedAudits.push(bucket.audit);
  }

  return mergedAudits.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

async function addAudit(
  type: Audit['type'],
  oldDoc: unknown | null,
  newDoc: unknown | null,
  deviceId: string,
  timestamp = new Date(),
): Promise<void> {
  const doc = new Audit({
    type,
    timestamp,
    device: new Types.ObjectId(deviceId),
    old: normalizeAuditPayload(oldDoc),
    new: normalizeAuditPayload(newDoc),
  });
  await doc.save();
  emit('audit');
}

const ACTIVITY_KIND_TYPES: Record<ActivityKind, Audit['type']> = {
  tools: 'tool',
  parts: 'part',
  jobs: 'job',
  schedule: 'schedule',
};

// What the shop floor does: stock taken or added, jobs added, started, stopped or moved on, and the
// schedule. Everything else (edits to names, prices, routings...) is shown only with `every`.
const SHOP_ACTIVITY = {
  $or: [
    {
      type: { $in: ['tool', 'part'] },
      'old.stock': { $type: 'number' },
      'new.stock': { $type: 'number' },
      $expr: { $ne: ['$old.stock', '$new.stock'] },
    },
    { type: 'job', old: null },
    {
      type: 'job',
      old: { $ne: null },
      $expr: {
        $or: [
          { $ne: ['$old.status', '$new.status'] },
          { $ne: ['$old.productionTasks', '$new.productionTasks'] },
        ],
      },
    },
    { type: 'schedule' },
  ],
};

const SEARCH_FIELDS = ['description', 'item', 'part', 'name', 'operation', 'machine'];

// The Activity feed, newest first, with close edits of one record by one device merged.
async function getActivityFeed({
  every = false,
  kind,
  deviceId,
  search,
  limit = 20,
  offset = 0,
}: Omit<ActivityFeedQuery, 'limit' | 'offset'> & {
  limit?: number;
  offset?: number;
}): Promise<ActivityAuditPage> {
  const and: Record<string, unknown>[] = [
    { type: kind ? ACTIVITY_KIND_TYPES[kind] : { $nin: Array.from(hiddenAuditTypes) } },
  ];
  if (!every) and.push(SHOP_ACTIVITY);
  if (deviceId && Types.ObjectId.isValid(deviceId)) {
    and.push({ device: new Types.ObjectId(deviceId) });
  }
  const text = search?.trim();
  if (text) {
    const pattern = new RegExp(escapeRegExp(text), 'i');
    const number = /^#?\d+$/.test(text) ? Number(text.replace('#', '')) : null;
    and.push({
      $or: [
        ...SEARCH_FIELDS.flatMap((field) => [
          { [`new.${field}`]: pattern },
          { [`old.${field}`]: pattern },
        ]),
        ...(number === null ? [] : [{ 'new.jobNumber': number }, { 'old.jobNumber': number }]),
      ],
    });
  }

  const audits = await Audit.find({ $and: and }, 'type timestamp device old new')
    .sort({ timestamp: 1, _id: 1 })
    .populate('device', 'displayName deviceType')
    .lean<ActivityAudit[]>();

  const mergedAudits = mergeActivityAudits(audits);

  return {
    items: mergedAudits.slice(offset, offset + limit),
    hasMore: offset + limit < mergedAudits.length,
  };
}

async function addToolAudit(
  oldTool: ToolDoc | ToolPopulatedDoc | null,
  newTool: ToolDoc | ToolPopulatedDoc,
  deviceId: string,
): Promise<void> {
  await addAudit('tool', oldTool, newTool, deviceId);
  emit('tool_audit');
}

async function getToolAudits(id: string, from: string, to: string): Promise<AuditDoc[]> {
  const projection =
    'timestamp device new.stock old.stock new.onOrder old.onOrder new.cost old.cost';

  const docsInRange = await Audit.find(
    {
      type: 'tool',
      'old._id': new Types.ObjectId(id),
      timestamp: { $gte: from, $lte: to },
    },
    projection,
  ).populate('device', 'displayName deviceType');
  if (!docsInRange.length) return [];

  const previousDoc = await Audit.findOne(
    { type: 'tool', 'old._id': new Types.ObjectId(id), timestamp: { $lt: from } },
    projection,
  )
    .sort({
      _id: -1,
    })
    .populate('device', 'displayName deviceType');
  //.lean();
  return previousDoc ? [previousDoc, ...docsInRange] : docsInRange;
}

// Lowest and highest non-zero cost ever recorded for a tool, across all of its audits.
async function getToolCostRange(id: string): Promise<{ low: number | null; high: number | null }> {
  const toolId = new Types.ObjectId(id);
  const [range] = await Audit.aggregate<{ low: number; high: number }>([
    { $match: { type: 'tool', $or: [{ 'old._id': toolId }, { 'new._id': toolId }] } },
    { $project: { cost: ['$old.cost', '$new.cost'] } },
    { $unwind: '$cost' },
    // $gt: 0 only matches numbers, so null/missing costs drop out too
    { $match: { cost: { $gt: 0 } } },
    { $group: { _id: null, low: { $min: '$cost' }, high: { $max: '$cost' } } },
  ]);
  return { low: range?.low ?? null, high: range?.high ?? null };
}

async function getAllToolAudits(from: string, to: string): Promise<ActivityAudit[]> {
  const projection = 'timestamp device new old.stock';

  const audits = await Audit.find(
    {
      type: 'tool',
      timestamp: { $gte: from, $lte: to },
    },
    projection,
  )
    .sort({ timestamp: 1, _id: 1 })
    .populate('device', 'displayName deviceType')
    .lean<ActivityAudit[]>();

  return mergeActivityAudits(audits);
}

async function getLatestToolStockChangeTimestamps(): Promise<Map<string, Date>> {
  const audits = await Audit.aggregate<ToolStockChangeAudit>([
    {
      $match: {
        type: 'tool',
        'old.stock': { $type: 'number' },
        'new.stock': { $type: 'number' },
      },
    },
    {
      $match: {
        $expr: { $ne: ['$old.stock', '$new.stock'] },
      },
    },
    {
      $sort: {
        timestamp: -1,
        _id: -1,
      },
    },
    {
      $group: {
        _id: '$new._id',
        timestamp: { $first: '$timestamp' },
      },
    },
  ]);

  return new Map(audits.map((audit) => [String(audit._id), new Date(audit.timestamp)]));
}

async function addPartAudit(
  oldPart: PartDoc | Part | null,
  newPart: PartDoc | Part,
  deviceId: string,
): Promise<void> {
  await addAudit('part', oldPart, newPart, deviceId);
  emit('part_audit');
}

async function addJobAudit(
  oldJob: JobDoc | null,
  newJob: JobDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('job', oldJob, newJob, deviceId);
}

async function addImageAudit(
  oldImage: ImageDoc | null,
  newImage: ImageDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('image', oldImage, newImage, deviceId);
}

async function addDocumentAudit(
  oldDocument: StoredDocumentDoc | null,
  newDocument: StoredDocumentDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('document', oldDocument, newDocument, deviceId);
}

async function getPartAudits(id: string, from: string, to: string): Promise<AuditDoc[]> {
  const projection = 'timestamp device new.stock old.stock';
  const docsInRange = await Audit.find(
    {
      type: 'part',
      'old._id': new Types.ObjectId(id),
      timestamp: { $gte: from, $lte: to },
    },
    projection,
  ).populate('device', 'displayName deviceType');
  if (!docsInRange.length) return [];

  const previousDoc = await Audit.findOne(
    { type: 'part', 'old._id': new Types.ObjectId(id), timestamp: { $lt: from } },
    projection,
  )
    .sort({
      _id: -1,
    })
    .populate('device', 'displayName deviceType');
  //.lean();
  return previousDoc ? [previousDoc, ...docsInRange] : docsInRange;
}

async function getMaterialAudits(id: string, from: string, to: string): Promise<AuditDoc[]> {
  const projection = 'timestamp device new.costPerFoot old.costPerFoot';
  const materialId = new Types.ObjectId(id);

  // Match on `new._id` so the create audit's initial cost is included, and sort by timestamp
  // because backfilled cost changes are inserted out of chronological order.
  const docsInRange = await Audit.find(
    {
      type: 'material',
      'new._id': materialId,
      timestamp: { $gte: from, $lte: to },
    },
    projection,
  )
    .sort({ timestamp: 1, _id: 1 })
    .populate('device', 'displayName deviceType');
  if (!docsInRange.length) return [];

  const previousDoc = await Audit.findOne(
    { type: 'material', 'new._id': materialId, timestamp: { $lt: from } },
    projection,
  )
    .sort({
      timestamp: -1,
      _id: -1,
    })
    .populate('device', 'displayName deviceType');

  return previousDoc ? [previousDoc, ...docsInRange] : docsInRange;
}

// Material audits from `from` through `to`, oldest first. With `from`, the latest audit before it
// leads the list, since its cost was in effect at the start of the range.
async function getMaterialCostAudits(id: string, from?: Date, to?: Date): Promise<AuditDoc[]> {
  const projection =
    'timestamp device new.costPerFoot new.costPerPiece new.supplier old.costPerFoot old.costPerPiece old.supplier';
  const materialId = new Types.ObjectId(id);

  const query: Record<string, unknown> = { type: 'material', 'new._id': materialId };
  if (from || to) {
    query.timestamp = {
      ...(from ? { $gte: from.toISOString() } : {}),
      ...(to ? { $lte: to.toISOString() } : {}),
    };
  }

  const audits = await Audit.find(query, projection)
    .sort({ timestamp: 1, _id: 1 })
    .populate('device', 'displayName deviceType');
  if (!from) return audits;

  const previousDoc = await Audit.findOne(
    { type: 'material', 'new._id': materialId, timestamp: { $lt: from.toISOString() } },
    projection,
  )
    .sort({ timestamp: -1, _id: -1 })
    .populate('device', 'displayName deviceType');

  return previousDoc ? [previousDoc, ...audits] : audits;
}

// The latest material audit at or before `at`; its `new` snapshot is the material's state then.
async function findMaterialAuditAt(id: string, at: Date): Promise<AuditDoc | null> {
  return await Audit.findOne(
    { type: 'material', 'new._id': new Types.ObjectId(id), timestamp: { $lte: at.toISOString() } },
    'timestamp new',
  ).sort({ timestamp: -1, _id: -1 });
}

async function findMaterialAuditAfter(id: string, at: Date): Promise<AuditDoc | null> {
  return await Audit.findOne(
    { type: 'material', 'new._id': new Types.ObjectId(id), timestamp: { $gt: at.toISOString() } },
    'timestamp',
  ).sort({ timestamp: 1, _id: 1 });
}

async function getAllPartAudits(from: string, to: string): Promise<ActivityAudit[]> {
  const projection = 'timestamp device new old.stock';

  const audits = await Audit.find(
    {
      type: 'part',
      timestamp: { $gte: from, $lte: to },
    },
    projection,
  )
    .sort({ timestamp: 1, _id: 1 })
    .populate('device', 'displayName deviceType')
    .lean<ActivityAudit[]>();

  return mergeActivityAudits(audits);
}

async function getAllJobAudits(from: string, to: string): Promise<ActivityAudit[]> {
  const audits = await Audit.find(
    {
      type: 'job',
      timestamp: { $gte: from, $lte: to },
    },
    'timestamp device old new',
  )
    .sort({ timestamp: -1, _id: -1 })
    .populate('device', 'displayName deviceType')
    .lean<ActivityAudit[]>();

  return enrichJobAuditsWithPartImages(audits);
}

async function addMaterialAudit(
  oldMaterial: MaterialDoc | null,
  newMaterial: MaterialDoc | null,
  deviceId: string,
  timestamp?: Date,
): Promise<void> {
  await addAudit('material', oldMaterial, newMaterial, deviceId, timestamp);
}

async function addCustomerAudit(
  oldCustomer: CustomerDoc | null,
  newCustomer: CustomerDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('customer', oldCustomer, newCustomer, deviceId);
}

async function addSupplierAudit(
  oldSupplier: SupplierDoc | null,
  newSupplier: SupplierDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('supplier', oldSupplier, newSupplier, deviceId);
}

async function addShipperAudit(
  oldShipper: ShipperDoc | null,
  newShipper: ShipperDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('shipper', oldShipper, newShipper, deviceId);
}

async function addShipmentAudit(
  oldShipment: ShipmentDoc | null,
  newShipment: ShipmentDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('shipment', oldShipment, newShipment, deviceId);
}

async function addVendorAudit(
  oldVendor: VendorDoc | null,
  newVendor: VendorDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('vendor', oldVendor, newVendor, deviceId);
}

async function addReportAudit(
  oldReport: EmailReportDoc | null,
  newReport: EmailReportDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('report', oldReport, newReport, deviceId);
}

async function addPartNoteAudit(
  oldNote: PartNoteDoc | null,
  newNote: PartNoteDoc | null,
  deviceId: string,
): Promise<void> {
  await addAudit('part_note', oldNote, newNote, deviceId);
}

export type StockItemType = 'part' | 'tool';
export type StockRankSort =
  | 'changes'
  | 'unitsMoved'
  | 'unitsOut'
  | 'unitsIn'
  | 'net'
  | 'lastChangedAt';

type StockChangeFilter = {
  type: StockItemType;
  // Changes this size or larger are taken as data-entry mistakes, such as a barcode scanned into
  // the stock field, and kept out of the totals.
  maxChange: number;
  from?: Date;
  to?: Date;
  itemId?: string;
  customerId?: string;
};

export type StockChangeTotals = {
  changes: number;
  // Changes left out as mistakes (at least maxChange units).
  outliers: number;
  unitsIn: number;
  unitsOut: number;
  unitsMoved: number;
  net: number;
};

export type StockRankItem = StockChangeTotals & {
  itemId: string;
  firstChangedAt: Date;
  lastChangedAt: Date;
  // From the newest audit, so an item deleted since still has a name.
  snapshot: { part?: string; description?: string; item?: string; customer?: unknown };
};

export type StockChange = {
  timestamp: Date;
  device: string | null;
  from: number;
  to: number;
  change: number;
  outlier: boolean;
};

// A stock change is an edit whose old and new snapshots both hold a stock number, and the numbers
// differ. Creating an item (no old) and deleting one (no new) aren't changes.
function stockChangeMatch({ type, from, to, itemId, customerId }: StockChangeFilter) {
  return [
    {
      $match: {
        type,
        'old.stock': { $type: 'number' },
        'new.stock': { $type: 'number' },
        ...(from || to
          ? { timestamp: { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) } }
          : {}),
        ...(itemId ? { 'new._id': new Types.ObjectId(itemId) } : {}),
        // Stock adjustments store the customer as an id, edits from the part form store it
        // populated.
        ...(customerId
          ? {
              $or: [
                { 'new.customer': new Types.ObjectId(customerId) },
                { 'new.customer._id': new Types.ObjectId(customerId) },
              ],
            }
          : {}),
      },
    },
    { $match: { $expr: { $ne: ['$old.stock', '$new.stock'] } } },
  ];
}

const deltaExpr = { $subtract: ['$new.stock', '$old.stock'] };

function totalsGroup(maxChange: number) {
  const outlier = { $gte: [{ $abs: deltaExpr }, maxChange] };
  // Sums the delta (or a part of it) of changes that aren't outliers.
  const sumKept = (expr: unknown) => ({ $sum: { $cond: [outlier, 0, expr] } });
  return {
    changes: sumKept(1),
    outliers: { $sum: { $cond: [outlier, 1, 0] } },
    unitsIn: sumKept({ $max: [deltaExpr, 0] }),
    unitsOut: sumKept({ $max: [{ $subtract: ['$old.stock', '$new.stock'] }, 0] }),
    net: sumKept(deltaExpr),
  };
}

function toTotals(totals: Omit<StockChangeTotals, 'unitsMoved'> | undefined): StockChangeTotals {
  const unitsIn = totals?.unitsIn ?? 0;
  const unitsOut = totals?.unitsOut ?? 0;
  return {
    changes: totals?.changes ?? 0,
    outliers: totals?.outliers ?? 0,
    unitsIn,
    unitsOut,
    unitsMoved: unitsIn + unitsOut,
    net: totals?.net ?? 0,
  };
}

// Parts or tools ranked by how their stock changed over a range, with totals over every item. An
// item whose only changes were outliers is still listed, with zero units.
async function rankStockChanges(
  filter: StockChangeFilter & {
    sort: StockRankSort;
    order: 'asc' | 'desc';
    limit: number;
    offset: number;
  },
): Promise<{ items: StockRankItem[]; total: number; totals: StockChangeTotals }> {
  const direction = filter.order === 'asc' ? 1 : -1;
  const [result] = await Audit.aggregate<{
    items: (Omit<StockRankItem, 'itemId'> & { _id: Types.ObjectId })[];
    count: { n: number }[];
    totals: StockChangeTotals[];
  }>([
    ...stockChangeMatch(filter),
    { $sort: { timestamp: 1, _id: 1 } },
    {
      $group: {
        _id: '$new._id',
        ...totalsGroup(filter.maxChange),
        firstChangedAt: { $first: '$timestamp' },
        lastChangedAt: { $last: '$timestamp' },
        snapshot: {
          $last: {
            part: '$new.part',
            description: '$new.description',
            item: '$new.item',
            customer: '$new.customer',
          },
        },
      },
    },
    { $addFields: { unitsMoved: { $add: ['$unitsIn', '$unitsOut'] } } },
    {
      $facet: {
        items: [
          { $sort: { [filter.sort]: direction, _id: 1 } },
          { $skip: filter.offset },
          { $limit: filter.limit },
        ],
        count: [{ $count: 'n' }],
        totals: [
          {
            $group: {
              _id: null,
              changes: { $sum: '$changes' },
              outliers: { $sum: '$outliers' },
              unitsIn: { $sum: '$unitsIn' },
              unitsOut: { $sum: '$unitsOut' },
              unitsMoved: { $sum: '$unitsMoved' },
              net: { $sum: '$net' },
            },
          },
        ],
      },
    },
  ]);

  return {
    items: (result?.items ?? []).map(({ _id, ...item }) => ({ itemId: String(_id), ...item })),
    total: result?.count[0]?.n ?? 0,
    totals: toTotals(result?.totals[0]),
  };
}

// Each tool's stock taken out and put back, by shop day, with what it cost. Outliers (see
// maxChange) are left out. A tool's name and category are its current ones, or its last edit's if
// it has been deleted since.
async function getToolUseByDay(filter: {
  from: Date;
  to: Date;
  timeZone: string;
  maxChange: number;
}): Promise<ToolUseRow[]> {
  const unitsOut = { $max: [{ $subtract: ['$old.stock', '$new.stock'] }, 0] };
  const unitsIn = { $max: [deltaExpr, 0] };
  const cost = { $ifNull: ['$new.cost', { $ifNull: ['$old.cost', 0] }] };
  const groups = await Audit.aggregate<{
    _id: { day: string; tool: Types.ObjectId };
    unitsOut: number;
    unitsIn: number;
    costOut: number;
    costIn: number;
    snapshot: { item?: string; description?: string; category?: string; toolType?: unknown };
  }>([
    ...stockChangeMatch({
      type: 'tool',
      from: filter.from,
      to: filter.to,
      maxChange: filter.maxChange,
    }),
    { $match: { $expr: { $lt: [{ $abs: deltaExpr }, filter.maxChange] } } },
    { $sort: { timestamp: 1, _id: 1 } },
    {
      $group: {
        _id: {
          day: {
            $dateToString: { format: '%Y-%m-%d', date: '$timestamp', timezone: filter.timeZone },
          },
          tool: '$new._id',
        },
        unitsOut: { $sum: unitsOut },
        unitsIn: { $sum: unitsIn },
        costOut: { $sum: { $multiply: [unitsOut, cost] } },
        costIn: { $sum: { $multiply: [unitsIn, cost] } },
        snapshot: {
          $last: {
            item: '$new.item',
            description: '$new.description',
            category: '$new.category',
            toolType: '$new.toolType',
          },
        },
      },
    },
    { $sort: { '_id.day': 1 } },
  ]);

  const ids = [...new Set(groups.map((group) => String(group._id.tool)))];
  const tools = await ToolModel.find({ _id: { $in: ids } }, 'item description category toolType')
    .lean()
    .exec();
  const toolById = new Map(tools.map((tool) => [String(tool._id), tool]));
  const text = (value: unknown) => (typeof value === 'string' ? value : '');

  return groups.map(({ _id, snapshot, ...totals }) => {
    const tool = toolById.get(String(_id.tool));
    return {
      day: _id.day,
      id: String(_id.tool),
      item: text(tool?.item ?? snapshot.item),
      description: text(tool?.description ?? snapshot.description),
      category: text(tool?.category ?? snapshot.category) || 'other',
      toolType: text(tool?.toolType ?? snapshot.toolType),
      ...totals,
    };
  });
}

// One item's stock changes over a range, oldest first, outliers included and flagged, with totals
// over the whole range.
async function getStockChanges(
  filter: StockChangeFilter & { itemId: string; limit: number; offset: number },
): Promise<{ items: StockChange[]; total: number; totals: StockChangeTotals }> {
  const match = stockChangeMatch(filter);
  const [page, [totals]] = await Promise.all([
    Audit.aggregate<{
      items: {
        timestamp: Date;
        device?: string | null;
        from: number;
        to: number;
        outlier: boolean;
      }[];
      count: { n: number }[];
    }>([
      ...match,
      {
        $facet: {
          items: [
            { $sort: { timestamp: 1, _id: 1 } },
            { $skip: filter.offset },
            { $limit: filter.limit },
            {
              $lookup: {
                from: 'devices',
                localField: 'device',
                foreignField: '_id',
                as: 'device',
                pipeline: [{ $project: { displayName: 1 } }],
              },
            },
            {
              $project: {
                _id: 0,
                timestamp: 1,
                device: { $first: '$device.displayName' },
                from: '$old.stock',
                to: '$new.stock',
                outlier: { $gte: [{ $abs: deltaExpr }, filter.maxChange] },
              },
            },
          ],
          count: [{ $count: 'n' }],
        },
      },
    ]),
    Audit.aggregate<Omit<StockChangeTotals, 'unitsMoved'>>([
      ...match,
      { $group: { _id: null, ...totalsGroup(filter.maxChange) } },
    ]),
  ]);

  return {
    items: (page[0]?.items ?? []).map(({ timestamp, device, from, to, outlier }) => ({
      timestamp,
      device: device ?? null,
      from,
      to,
      change: to - from,
      outlier,
    })),
    total: page[0]?.count[0]?.n ?? 0,
    totals: toTotals(totals),
  };
}

const AuditService = {
  addAudit,
  rankStockChanges,
  getStockChanges,
  getToolUseByDay,
  getActivityFeed,
  addToolAudit,
  getToolAudits,
  getToolCostRange,
  getAllToolAudits,
  getLatestToolStockChangeTimestamps,
  addPartAudit,
  addJobAudit,
  getPartAudits,
  getMaterialAudits,
  getMaterialCostAudits,
  findMaterialAuditAt,
  findMaterialAuditAfter,
  getAllPartAudits,
  getAllJobAudits,
  addImageAudit,
  addDocumentAudit,
  addMaterialAudit,
  addCustomerAudit,
  addSupplierAudit,
  addShipperAudit,
  addShipmentAudit,
  addVendorAudit,
  addReportAudit,
  addPartNoteAudit,
};

export default AuditService;
