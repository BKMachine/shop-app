import { HttpError } from '@repo/utilities/errors';
import { isIsoMaterialCode, isoMaterialGroupIndexByCode } from '@repo/utilities/materials';
import { emit } from '../../../server/sockets.js';
import escapeRegExp from '../../../utilities/escapeRegExp.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';
import { getSortDirection } from '../../../utilities/sorting.js';
import Audit from '../audit/audit_service.js';
// Registers the supplier and vendor models that tools populate from.
import '../supplier/supplier_model.js';
import '../vendor/vendor_model.js';
import Tool, { type ToolDoc, type ToolPopulatedDoc } from './tool_model.js';

const validSortFields = new Set([
  'description',
  'vendor.name',
  'item',
  'coating',
  'location',
  'position',
  'stock',
  'toolType',
  'flutes',
  'cost',
]);

function buildToolQuery(filters: ToolListFilters) {
  const query: Record<string, unknown> = {};
  const exprConditions: Record<string, unknown>[] = [];
  const selectedToolType = filters.toolType?.trim();
  const hiddenToolTypePatterns = (filters.hiddenToolTypes ?? [])
    .map((toolType) => toolType.trim())
    .filter(Boolean)
    .map((toolType) => new RegExp(`^${escapeRegExp(toolType)}$`, 'i'));

  if (filters.category && filters.category !== 'all') query.category = filters.category;
  if (filters.location?.trim()) query.location = filters.location.trim();
  if (filters.position?.trim()) query.position = filters.position.trim();

  if (
    hiddenToolTypePatterns.length &&
    !hiddenToolTypePatterns.some((pattern) => pattern.test(selectedToolType ?? ''))
  ) {
    query.toolType = { $nin: hiddenToolTypePatterns };
  }

  if (selectedToolType) {
    query.toolType = new RegExp(`^${escapeRegExp(selectedToolType)}$`, 'i');
  }

  if (filters.search?.trim()) {
    const regex = new RegExp(escapeRegExp(filters.search.trim()), 'i');
    query.$or = [
      { description: regex },
      { item: regex },
      { barcode: regex },
      { barcodes: regex },
      { coating: regex },
    ];
  }

  if (isIsoMaterialCode(filters.isoMaterial)) {
    const divisor = 3 ** isoMaterialGroupIndexByCode[filters.isoMaterial];
    exprConditions.push({
      $gt: [{ $mod: [{ $floor: { $divide: ['$isoMaterials', divisor] } }, 3] }, 0],
    });
  }

  if (filters.cuttingDia?.trim()) {
    const cuttingDia = Number.parseFloat(filters.cuttingDia.trim());
    if (Number.isFinite(cuttingDia) && cuttingDia > 0) {
      exprConditions.push({
        $regexMatch: {
          input: { $toString: '$cuttingDia' },
          regex: `^${escapeRegExp(cuttingDia.toString())}`,
        },
      });
    }
  }

  if (filters.minFluteLength?.trim()) {
    const minFluteLength = Number.parseFloat(filters.minFluteLength);
    if (Number.isFinite(minFluteLength)) query.fluteLength = { $gte: minFluteLength };
  }

  if (filters.lowStock) exprConditions.push({ $lte: ['$stock', '$reorderThreshold'] });

  if (exprConditions.length === 1) {
    query.$expr = exprConditions[0];
  } else if (exprConditions.length > 1) {
    query.$expr = { $and: exprConditions };
  }

  return query;
}

function getSortField(filters: ToolListFilters): string {
  return filters.sort && validSortFields.has(filters.sort) ? filters.sort : 'description';
}

function getSortValue(tool: ToolPopulatedDoc, field: string): string | number {
  if (field === 'vendor.name') {
    return tool.vendor?.name ?? '';
  }

  const value = (tool as unknown as Record<string, unknown>)[field];
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return value;
  return '';
}

function compareTools(
  left: ToolPopulatedDoc,
  right: ToolPopulatedDoc,
  field: string,
  direction: 1 | -1,
): number {
  const leftValue = getSortValue(left, field);
  const rightValue = getSortValue(right, field);

  if (typeof leftValue === 'number' && typeof rightValue === 'number') {
    if (leftValue === rightValue) return 0;
    return leftValue > rightValue ? direction : -direction;
  }

  const result = String(leftValue).localeCompare(String(rightValue), undefined, {
    numeric: true,
    sensitivity: 'base',
  });

  return result * direction;
}

async function list(filters: ToolListFilters = {}): Promise<ToolListDocs> {
  // Limit is between 1 and 100, default 10.
  // Offset is 0 or more, default 0.
  const limit = clampLimit(filters.limit, 10, 100);
  const offset = clampOffset(filters.offset);
  const query = buildToolQuery(filters);
  const sortField = getSortField(filters);
  const direction = getSortDirection(filters.order);

  if (sortField === 'vendor.name') {
    const items = (await Tool.find(query)
      .populate<{ vendor?: Vendor | null }>('vendor')
      .populate<{ supplier?: Supplier | null }>('supplier')) as ToolPopulatedDoc[];
    const sortedItems = [...items].sort((left, right) =>
      compareTools(left, right, sortField, direction),
    );
    const pagedItems = sortedItems.slice(offset, offset + limit);

    return {
      items: pagedItems,
      total: sortedItems.length,
      limit,
      offset,
      hasMore: offset + pagedItems.length < sortedItems.length,
    };
  }

  const [items, total] = (await Promise.all([
    Tool.find(query)
      .sort({ [sortField]: direction })
      .skip(offset)
      .limit(limit)
      .populate<{ vendor?: Vendor | null }>('vendor')
      .populate<{ supplier?: Supplier | null }>('supplier'),
    Tool.countDocuments(query),
  ])) as [ToolPopulatedDoc[], number];

  return {
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  };
}

async function findById(id: string): Promise<ToolPopulatedDoc | null> {
  return Tool.findById(id)
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
}

async function findByScanCode(scanCode: string): Promise<ToolPopulatedDoc | null> {
  return Tool.findOne({
    $or: [{ item: scanCode }, { barcode: scanCode }, { barcodes: scanCode }],
  })
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
}

// Tools that need ordering: auto reorders at or below their threshold, plus manual orders
async function getReorders(): Promise<ToolPopulatedDoc[]> {
  return Tool.find({
    $or: [
      { autoReorder: true, $expr: { $lte: ['$stock', '$reorderThreshold'] } },
      { manualOrderQty: { $gt: 0 } },
    ],
    vendor: { $ne: null },
    supplier: { $ne: null },
  })
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
}

/** A tool's item number and barcodes: whatever a scan can match it by. */
function scanCodesOf(tool: Pick<ToolFields, 'item' | 'barcode' | 'barcodes'>): string[] {
  return [tool.item, tool.barcode, ...(tool.barcodes ?? [])].filter(
    (scanCode): scanCode is string => typeof scanCode === 'string' && scanCode !== '',
  );
}

/** A scan has to find one tool, so no two tools (and no two codes on one) may share a code. */
async function assertUniqueScanCodes(
  tool: Pick<ToolFields, 'item' | 'barcode' | 'barcodes'>,
  currentToolId?: string,
) {
  const scanCodes = scanCodesOf(tool);
  if (new Set(scanCodes).size !== scanCodes.length) {
    throw new HttpError(400, 'Tool scan codes must be unique.');
  }

  for (const scanCode of scanCodes) {
    const existingTool = await findByScanCode(scanCode);
    if (!existingTool) continue;
    if (currentToolId && String(existingTool._id) === currentToolId) continue;
    throw new HttpError(400, `Scan code already exists: ${scanCode}`);
  }
}

async function create(data: ToolCreate, deviceId: string): Promise<ToolDoc> {
  await assertUniqueScanCodes(data);
  const tool = new Tool({ ...data, stockLastUpdatedAt: null });
  await tool.save();
  emit('tool', tool);
  await Audit.addToolAudit(null, tool, deviceId);
  return tool;
}

async function update(newTool: ToolUpdate, deviceId: string): Promise<ToolPopulatedDoc | null> {
  const id = newTool._id;
  await assertUniqueScanCodes(newTool, id);
  const oldTool: ToolDoc | null = await Tool.findById(id);
  if (!oldTool) throw new Error(`Missing tool document id: ${id}`);
  const computedTool = computedToolChanges(oldTool, newTool);
  const updatedTool = await Tool.findByIdAndUpdate(id, computedTool, { returnDocument: 'after' })
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
  if (!updatedTool) throw new Error(`Unable to update tool document id: ${id}`);
  emit('tool', updatedTool);
  await Audit.addToolAudit(oldTool, updatedTool, deviceId);
  return updatedTool;
}

async function pick(
  scanCode: string,
  deviceId: string,
): Promise<{ status: number; tool: ToolPopulatedDoc | null }> {
  const oldTool = await findByScanCode(scanCode);
  if (!oldTool) return { status: 404, tool: null };
  if (oldTool.stock <= 0) return { status: 400, tool: oldTool };
  const id = oldTool._id;

  const newTool = oldTool.toObject();
  newTool.stock--;

  const computedTool = computedToolChanges(oldTool, newTool);
  const updatedTool = await Tool.findByIdAndUpdate(id, computedTool, { returnDocument: 'after' })
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
  if (!updatedTool) throw new Error(`Unable to update tool document id: ${id}`);
  emit('tool', updatedTool);
  await Audit.addToolAudit(oldTool, updatedTool, deviceId);
  return { status: 200, tool: updatedTool };
}

async function stock(
  id: string,
  amount: number,
  deviceId: string,
): Promise<{ status: number; tool: ToolPopulatedDoc | null }> {
  const oldTool = await Tool.findById(id);
  if (!oldTool) return { status: 404, tool: null };
  if (oldTool.stock + amount < 0) return { status: 400, tool: null };

  const newTool = oldTool.toObject();
  newTool.stock += amount;

  const computedTool = computedToolChanges(oldTool, newTool);
  const updatedTool = await Tool.findByIdAndUpdate(id, computedTool, { returnDocument: 'after' })
    .populate<{ vendor?: Vendor | null }>('vendor')
    .populate<{ supplier?: Supplier | null }>('supplier');
  if (!updatedTool) throw new Error(`Unable to update tool document id: ${id}`);
  emit('tool', updatedTool);
  await Audit.addToolAudit(oldTool, updatedTool, deviceId);
  return { status: 200, tool: updatedTool };
}

function computedToolChanges<
  T extends {
    onOrder: boolean;
    manualOrderQty?: number;
    stockLastUpdatedAt?: string | null;
    orderedOn?: string;
    stock: number;
  },
>(oldTool: Pick<ToolFields, 'onOrder' | 'stock' | 'stockLastUpdatedAt'>, newTool: T): T {
  // Set the orderedOn date if onOrder is newly set to true
  if (newTool.onOrder && !oldTool.onOrder) newTool.orderedOn = new Date().toISOString();
  // Assume if the current stock has increased that the order has been fulfilled
  if (newTool.stock > oldTool.stock) {
    newTool.onOrder = false;
    newTool.manualOrderQty = 0;
  }
  newTool.stockLastUpdatedAt =
    newTool.stock !== oldTool.stock
      ? new Date().toISOString()
      : (oldTool.stockLastUpdatedAt ?? null);
  return newTool;
}

function getToolLocations(): Promise<string[]> {
  return Tool.distinct('location', { location: { $ne: null } });
}

function getToolPositions(location: string): Promise<string[]> {
  return Tool.distinct('position', { location, position: { $ne: null } });
}

export default {
  list,
  findById,
  findByScanCode,
  create,
  update,
  getReorders,
  pick,
  stock,
  getToolLocations,
  getToolPositions,
};
