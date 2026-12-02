import { Types } from 'mongoose';
import { emit } from '../../../server/sockets.js';
import { getEntityIdOrNull } from '../../../utilities/entities.js';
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

async function getAllAudits(
  types?: Audit['type'][],
  limit = 20,
  offset = 0,
): Promise<ActivityAuditPage> {
  const query: {
    type?: { $in?: Audit['type'][]; $nin?: Audit['type'][] };
  } = {};

  if (types?.length) {
    query.type = { $in: types };
  } else {
    query.type = { $nin: Array.from(hiddenAuditTypes) };
  }

  const audits = await Audit.find(query, 'type timestamp device old new')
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

const AuditService = {
  addAudit,
  getAllAudits,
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
