import { DateTime } from 'luxon';
import { parseJobDateValue } from '@/lib/job_dates';
import { formatCycle } from '@/plugins/utils';

/**
 * Turns an audit's before/after records into plain "what changed" rows:
 * only fields that really changed, by readable names, with linked records
 * shown by name instead of database id.
 *
 * Keep the tables below in step with the database: when an audited record gains
 * or renames a field, give it a name here (see CLAUDE.md at the repo root).
 */

export type AuditDiffState = 'changed' | 'added' | 'removed';

export type AuditFieldRow = {
  key: string;
  label: string;
  before: string;
  after: string;
  state: AuditDiffState;
  /** Computed by the app (e.g. shop rate), not typed in by anyone. */
  recalculated?: boolean;
};

type AnyRecord = Record<string, unknown>;

/** Bookkeeping every record has; never worth a row. */
const META_FIELDS = new Set(['_id', 'id', '__v', 'createdAt', 'updatedAt']);

/** Fields whose readable twin is already on the record (machine beside machineId, ...). */
const HIDDEN_FIELDS: Partial<Record<Audit['type'], string[]>> = {
  schedule: ['job', 'routingId', 'machineId'],
  job: ['part', 'customer'],
  part_note: ['createdByDeviceId', 'updatedByDeviceId', 'partId'],
};

/** Objects the app computes from other fields. */
const RECALCULATED_FIELDS = new Set(['derived']);

const LABELS: Record<string, string> = {
  actualProductionQty: 'Actual qty',
  autoReorder: 'Auto reorder',
  barLength: 'Bar length',
  blanksPerPart: 'Blanks per part',
  customerPo: 'Customer PO',
  customerSuppliedMaterial: 'Customer-supplied material',
  directParentCount: 'Used in assemblies',
  directSubComponentCount: 'Sub-components',
  documentIds: 'Documents',
  hasIncompleteSubComponentCosts: 'Sub-component costs missing',
  img: 'Main image',
  imageIds: 'Images',
  isMetric: 'Metric',
  createdByDisplayName: 'Created by',
  updatedByDisplayName: 'Updated by',
  jobNumber: 'Job #',
  lastDay: 'Last day',
  lineId: 'Line ID',
  machineName: 'Machine',
  materialCutType: 'Material cut type',
  materialLength: 'Material length',
  materialOnHandOn: 'Material on hand',
  materialOrderedOn: 'Material ordered',
  onOrder: 'On order',
  op: 'Op',
  orderedOn: 'Ordered on',
  partFilesPath: 'Files path',
  partNumber: 'Part #',
  partsPerCount: 'Parts per cycle',
  po: 'PO',
  productionTasks: 'Production tasks',
  productLink: 'Product link',
  qty: 'Qty',
  remnantLength: 'Remnant length',
  shipDate: 'Ship date',
  shipmentRecords: 'Recorded shipments',
  shipmentSchedule: 'Planned shipments',
  shippedAt: 'Shipped',
  shopRate: 'Shop rate',
  stockLastUpdatedAt: 'Stock counted',
  subComponentIds: 'Sub-components',
  time: 'Cycle time',
};

const MONEY_FIELDS = new Set(['price', 'cost', 'costPerFoot', 'costPerPiece', 'amount']);
const ENUM_FIELDS = new Set(['status', 'priority', 'kind', 'materialCutType', 'machineType']);
const ID_LIST_NOUNS: Record<string, string> = { imageIds: 'image', documentIds: 'document' };

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

function isRecord(value: unknown): value is AnyRecord {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isEmpty(value: unknown) {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (Array.isArray(value) && value.length === 0)
  );
}

export function humanizeKey(key: string) {
  const label = LABELS[key];
  if (label) return label;
  const words = key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Calendar dates (due, started, ordered...) carry no meaningful time of day. */
function isDateOnlyField(key: string) {
  return /(On|Date)$/.test(key) || key === 'start' || key === 'lastDay';
}

/**
 * A linked record (a field holding another record) compares by id, whether it was
 * stored as the id or loaded in full. List items (routing ops, shipments) are part
 * of the record itself, so they compare by content.
 */
function comparable(value: unknown, listItem = false): unknown {
  if (Array.isArray(value)) return value.map((entry) => comparable(entry, true));
  if (!isRecord(value)) return value;
  if (!listItem && typeof value._id === 'string') return value._id;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, entry]) => key !== '_id' && key !== '__v' && !isEmpty(entry))
      .map(([key, entry]) => [key, comparable(entry)]),
  );
}

export function sameValue(a: unknown, b: unknown, listItem = false) {
  if (isEmpty(a) && isEmpty(b)) return true;
  return JSON.stringify(comparable(a, listItem)) === JSON.stringify(comparable(b, listItem));
}

function recordLabel(record: AnyRecord): string {
  for (const key of ['name', 'description', 'part', 'partNumber', 'machineName', 'email']) {
    const value = record[key];
    if (typeof value === 'string' && value) return value;
  }
  return '';
}

/** Names for ids, collected from every linked record that came back loaded in full. */
export function collectRecordNames(audits: Audit[]) {
  const names = new Map<string, string>();
  const visit = (value: unknown, depth: number) => {
    if (depth > 4) return;
    if (Array.isArray(value)) {
      for (const entry of value) visit(entry, depth + 1);
      return;
    }
    if (!isRecord(value)) return;
    if (typeof value._id === 'string') {
      const label = recordLabel(value);
      if (label) names.set(value._id, label);
    }
    for (const entry of Object.values(value)) visit(entry, depth + 1);
  };
  for (const audit of audits) {
    visit(audit.old, 0);
    visit(audit.new, 0);
  }
  return names;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function formatValue(key: string, value: unknown, names: Map<string, string>): string {
  if (isEmpty(value)) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  if (typeof value === 'number') {
    if (MONEY_FIELDS.has(key)) return `$${value.toFixed(2)}`;
    if (key === 'shopRate') return `$${value.toFixed(2)}/hr`;
    if (key === 'time') return formatCycle(value);
    return formatNumber(value);
  }

  if (typeof value === 'string') {
    if (key === 'img' || key === 'logo') return 'Image';
    if (OBJECT_ID.test(value)) return names.get(value) ?? `Record …${value.slice(-5)}`;
    if (isDateOnlyField(key)) {
      const date = parseJobDateValue(value);
      if (date) return date.toLocaleDateString('en-US');
    }
    if (ISO_DATE.test(value)) {
      return DateTime.fromISO(value).toLocaleString(DateTime.DATE_SHORT);
    }
    if (ISO_DATETIME.test(value)) {
      const dateTime = DateTime.fromISO(value);
      if (dateTime.isValid) return dateTime.toLocaleString(DateTime.DATETIME_SHORT);
    }
    if (ENUM_FIELDS.has(key)) {
      const words = value.replace(/_/g, ' ');
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return value;
  }

  if (Array.isArray(value)) {
    const noun = ID_LIST_NOUNS[key] ?? 'item';
    return `${value.length} ${noun}${value.length === 1 ? '' : 's'}`;
  }

  if (isRecord(value)) {
    const label = recordLabel(value);
    if (label) return label;
    if (typeof value._id === 'string')
      return names.get(value._id) ?? `Record …${value._id.slice(-5)}`;
  }

  return JSON.stringify(value);
}

function itemKey(item: unknown): string | null {
  if (!isRecord(item)) return null;
  const id = item._id ?? item.id;
  return typeof id === 'string' ? id : null;
}

function itemLabel(parentKey: string, item: unknown, index: number, names: Map<string, string>) {
  if (isRecord(item)) {
    if (typeof item.machineName === 'string') {
      return item.op === undefined || item.op === null
        ? item.machineName
        : `${item.machineName} op ${item.op}`;
    }
    if (item.op !== undefined && item.op !== null) return `Op ${item.op}`;
    if (typeof item.partId === 'string')
      return names.get(item.partId) ?? `Sub-component ${index + 1}`;
    if (parentKey === 'shipmentSchedule' || parentKey === 'shipmentRecords') {
      return `Shipment ${index + 1}`;
    }
    const label = recordLabel(item);
    if (label) return label;
  }
  return `${humanizeKey(parentKey)} ${index + 1}`;
}

/** Pairs list items by id when every item has one, otherwise by position. */
function pairItems(before: unknown[], after: unknown[]) {
  const pairs: { before: unknown; after: unknown; index: number }[] = [];
  const allKeyed = [...before, ...after].every((item) => itemKey(item) !== null);

  if (allKeyed && before.length + after.length > 0) {
    const afterById = new Map(after.map((item) => [itemKey(item), item]));
    const seen = new Set<string | null>();
    before.forEach((item, index) => {
      const key = itemKey(item);
      seen.add(key);
      pairs.push({ before: item, after: afterById.get(key), index });
    });
    after.forEach((item, index) => {
      if (!seen.has(itemKey(item))) pairs.push({ before: undefined, after: item, index });
    });
    return pairs;
  }

  const length = Math.max(before.length, after.length);
  for (let index = 0; index < length; index += 1) {
    pairs.push({ before: before[index], after: after[index], index });
  }
  return pairs;
}

function stateFor(before: unknown, after: unknown): AuditDiffState {
  if (isEmpty(before)) return 'added';
  if (isEmpty(after)) return 'removed';
  return 'changed';
}

function diffObjectList(
  key: string,
  before: unknown[],
  after: unknown[],
  names: Map<string, string>,
): AuditFieldRow[] {
  const rows: AuditFieldRow[] = [];

  for (const pair of pairItems(before, after)) {
    if (sameValue(pair.before, pair.after, true)) continue;
    const label = itemLabel(key, pair.after ?? pair.before, pair.index, names);

    if (pair.before === undefined || pair.after === undefined) {
      const present = pair.after ?? pair.before;
      rows.push({
        key: `${key}.${pair.index}`,
        label: `${humanizeKey(key)}: ${label}`,
        before: pair.before === undefined ? '—' : 'Present',
        after: pair.after === undefined ? 'Removed' : summarizeItem(present, names),
        state: pair.before === undefined ? 'added' : 'removed',
      });
      continue;
    }

    const beforeRecord = isRecord(pair.before) ? pair.before : {};
    const afterRecord = isRecord(pair.after) ? pair.after : {};
    for (const field of new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)])) {
      if (META_FIELDS.has(field)) continue;
      if (sameValue(beforeRecord[field], afterRecord[field])) continue;
      rows.push({
        key: `${key}.${pair.index}.${field}`,
        label: `${label} · ${humanizeKey(field).toLowerCase()}`,
        before: formatValue(field, beforeRecord[field], names),
        after: formatValue(field, afterRecord[field], names),
        state: stateFor(beforeRecord[field], afterRecord[field]),
      });
    }
  }

  return rows;
}

/** Already in the item's label, or an id with a readable twin. */
const SUMMARY_SKIP = new Set(['op', 'machineName', 'machineId']);

/** One line for a whole list item that was added or removed. */
function summarizeItem(item: unknown, names: Map<string, string>) {
  if (!isRecord(item)) return formatValue('', item, names);
  return Object.entries(item)
    .filter(
      ([field, value]) => !META_FIELDS.has(field) && !isEmpty(value) && !SUMMARY_SKIP.has(field),
    )
    .slice(0, 4)
    .map(([field, value]) => `${humanizeKey(field)} ${formatValue(field, value, names)}`)
    .join(', ');
}

function isObjectList(value: unknown) {
  return Array.isArray(value) && value.some(isRecord);
}

function diffField(
  key: string,
  before: unknown,
  after: unknown,
  names: Map<string, string>,
): AuditFieldRow[] {
  if (sameValue(before, after)) return [];

  if (RECALCULATED_FIELDS.has(key) && (isRecord(before) || isRecord(after))) {
    const beforeRecord = isRecord(before) ? before : {};
    const afterRecord = isRecord(after) ? after : {};
    return [...new Set([...Object.keys(beforeRecord), ...Object.keys(afterRecord)])]
      .filter((field) => !sameValue(beforeRecord[field], afterRecord[field]))
      .map((field) => ({
        key: `${key}.${field}`,
        label: humanizeKey(field),
        before: formatValue(field, beforeRecord[field], names),
        after: formatValue(field, afterRecord[field], names),
        state: stateFor(beforeRecord[field], afterRecord[field]),
        recalculated: true,
      }));
  }

  if ((isObjectList(before) || isObjectList(after)) && !ID_LIST_NOUNS[key]) {
    const rows = diffObjectList(
      key,
      Array.isArray(before) ? before : [],
      Array.isArray(after) ? after : [],
      names,
    );
    if (rows.length > 0) return rows;
  }

  return [
    {
      key,
      label: humanizeKey(key),
      before: formatValue(key, before, names),
      after: formatValue(key, after, names),
      state: stateFor(before, after),
    },
  ];
}

export function getAuditFieldRows(audit: Audit, names: Map<string, string>): AuditFieldRow[] {
  const before = isRecord(audit.old) ? audit.old : {};
  const after = isRecord(audit.new) ? audit.new : {};
  const hidden = new Set(HIDDEN_FIELDS[audit.type] ?? []);

  // A new or removed record's computed values say nothing anyone did.
  if (!audit.old || !audit.new) {
    for (const key of RECALCULATED_FIELDS) hidden.add(key);
  }

  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !META_FIELDS.has(key) && !hidden.has(key))
    .flatMap((key) => diffField(key, before[key], after[key], names));
}

export function isHiddenAuditField(type: Audit['type'], key: string) {
  return META_FIELDS.has(key) || (HIDDEN_FIELDS[type] ?? []).includes(key);
}

export function isRecalculatedAuditField(key: string) {
  return RECALCULATED_FIELDS.has(key);
}
