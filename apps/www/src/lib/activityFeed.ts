import type { RouteLocationRaw } from 'vue-router';
import {
  humanizeKey,
  isHiddenAuditField,
  isRecalculatedAuditField,
  sameValue,
} from '@/lib/audit_diff';
import { themedColor } from '@/lib/colors';
import { getDeviceName } from '@/lib/device';
import type { useRecordImages } from '@/lib/recordImages';
import { uiIcons } from '@/lib/uiIcons';

type RecordImages = ReturnType<typeof useRecordImages>;

export type AuditAction = 'created' | 'deleted' | 'updated';

/** A short fact shown as a pill after the sentence: a stock change, what's left, a cost. */
interface ActivityFact {
  text: string;
  tone?: 'down' | 'up' | 'cost';
}

/** One change as the Activity feed tells it. */
export interface ActivityEvent {
  id: string;
  audit: Audit;
  type: Audit['type'];
  /** Shop activity (stock, job progress, schedule), or an edit only shown with every change. */
  kind: 'stock' | 'job' | 'schedule' | 'edit';
  time: Date;
  deviceId: string;
  device: string;
  image: string;
  subject: string;
  /** A second name beside the subject, such as a job's part. */
  detail: string;
  verb: string;
  facts: ActivityFact[];
  /** For a schedule change: what moved, such as "#169 op 50 → DT3". */
  line: string;
  machine: string;
}

/** A row of the feed: one change, or a run of like changes rolled into one. */
export interface ActivityRow {
  id: string;
  type: Audit['type'];
  kind: ActivityEvent['kind'];
  time: Date;
  device: string;
  events: ActivityEvent[];
}

const STATUS_LABELS: Record<string, string> = {
  open: 'Open',
  in_process: 'In process',
  machining_complete: 'Machining complete',
  closed: 'Closed',
  shipped: 'Shipped',
  on_hold: 'On hold',
};

const ENTITY_LABELS: Record<Audit['type'], string> = {
  tool: 'Tool',
  material: 'Material',
  part: 'Part',
  job: 'Job',
  shipment: 'Shipment',
  image: 'Image',
  document: 'Document',
  customer: 'Customer',
  supplier: 'Supplier',
  shipper: 'Shipper',
  vendor: 'Vendor',
  report: 'Email Report',
  part_note: 'Part Note',
  schedule: 'Schedule',
};

const PLURALS: Partial<Record<Audit['type'], string>> = {
  tool: 'tools',
  material: 'materials',
  part: 'parts',
  job: 'jobs',
  customer: 'customers',
  supplier: 'suppliers',
  part_note: 'part notes',
  schedule: 'schedule changes',
};

/** Each type's colour, for the dot and the side panel's edge. */
const ACTIVITY_COLORS: Partial<Record<Audit['type'], string>> = {
  tool: '#1e88e5',
  part: '#26a69a',
  job: '#ad1457',
  schedule: '#3949ab',
  material: '#7e57c2',
  customer: '#fb8c00',
  supplier: '#8d6e63',
  shipment: '#2e7d32',
  shipper: '#7cb342',
  vendor: '#8e24aa',
  report: '#546e7a',
  part_note: '#c0a000',
  image: '#78909c',
  document: '#78909c',
};

/** Lifted on the dark theme when it would be too dark to see, like the schedule's colours. */
export function activityColor(type: Audit['type'], dark: boolean): string {
  return themedColor(ACTIVITY_COLORS[type] ?? '#78909c', dark);
}

export function entityIcon(type: Audit['type']): string {
  return uiIcons[type] ?? 'mdi-database-edit-outline';
}

export function pluralOf(type: Audit['type']): string {
  return PLURALS[type] ?? 'records';
}

function normalizeRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

export function auditAction(audit: Audit): AuditAction {
  if (!audit.old && audit.new) return 'created';
  if (audit.old && !audit.new) return 'deleted';
  return 'updated';
}

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** What the change is about: a job by its number, anything else by its name. */
function auditSubject(audit: Audit): string {
  const record = normalizeRecord(audit.new ?? audit.old);
  const jobNumber = record.jobNumber;
  if (
    (audit.type === 'job' || audit.type === 'schedule') &&
    (typeof jobNumber === 'number' || typeof jobNumber === 'string')
  ) {
    return `Job #${jobNumber}`;
  }
  const name = ['originalName', 'filename', 'description', 'name', 'email', 'part', 'text']
    .map((key) => stringField(record, key))
    .find((value) => value && !OBJECT_ID.test(value));
  return name || ENTITY_LABELS[audit.type] || audit.type;
}

/** A picture for every kind of record, so the feed reads at a glance; '' when there is none. */
function auditImage(audit: Audit, images: RecordImages): string {
  for (const value of [audit.new, audit.old]) {
    const record = normalizeRecord(value);
    const field = (key: string) => stringField(record, key);
    const image = recordImage(audit.type, field, images);
    if (image) return image;
  }
  return '';
}

function recordImage(
  type: Audit['type'],
  field: (key: string) => string,
  images: RecordImages,
): string {
  switch (type) {
    case 'image':
      return field('relPath') ? `/images/${field('relPath')}` : '';
    case 'document':
      return field('entityType') === 'part' ? images.part(field('entityId')) : '';
    case 'part':
      return images.part(field('_id'), field('img'));
    case 'part_note':
      return images.part(field('partId'));
    case 'job':
      return images.part(field('part'));
    case 'schedule':
      return images.job(field('job'));
    case 'tool':
      return images.tool(field('img'), field('vendor'));
    case 'material':
      return images.supplier(field('supplier'));
    case 'shipment':
      return images.customer(field('customer'));
    default:
      return field('logo') || field('img');
  }
}

/** Where the record can be opened, if anywhere. */
export function auditRoute(audit: Audit): RouteLocationRaw | undefined {
  const record = normalizeRecord(audit.new ?? audit.old);
  const id = typeof record._id === 'string' ? record._id : undefined;
  const entityType = stringField(record, 'entityType');
  const entityId = stringField(record, 'entityId');
  if (audit.type === 'shipment') return { name: 'shipments' };
  if (audit.type === 'schedule') {
    const job = stringField(record, 'job');
    return job ? { name: 'viewJob', params: { id: job } } : { name: 'schedule' };
  }
  if (!id) return undefined;
  if (audit.type === 'tool') return { name: 'viewTool', params: { id } };
  if (audit.type === 'part') return { name: 'viewPart', params: { id } };
  if (audit.type === 'job') return { name: 'viewJob', params: { id } };
  if ((audit.type === 'image' || audit.type === 'document') && entityType === 'part' && entityId) {
    return { name: 'viewPart', params: { id: entityId } };
  }
  return undefined;
}

function isMetaField(key: string) {
  return ['_id', '__v', 'createdAt', 'updatedAt'].includes(key);
}

function isEmptyValue(value: unknown) {
  return value === null || value === undefined || value === '';
}

function isImageField(key: string) {
  return ['img', 'image', 'photo', 'logo', 'imageIds', 'images'].includes(key);
}

function indefiniteArticle(value: string) {
  return /^[aeiou]/i.test(value) ? 'an' : 'a';
}

function describeFieldChange(key: string, oldValue: unknown, newValue: unknown): string {
  if (isRecalculatedAuditField(key)) {
    const before = normalizeRecord(oldValue);
    const after = normalizeRecord(newValue);
    return before.shopRate !== after.shopRate ? 'Shop rate recalculated' : 'Recalculated';
  }
  if (key === 'img') {
    if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) return 'Added the Main image';
    if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) return 'Removed the Main image';
    return 'Updated the Main image';
  }
  if (key === 'onOrder' && typeof newValue === 'boolean') {
    return newValue ? 'Flagged for reorder' : 'Restocked';
  }
  if (isImageField(key)) {
    if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) return 'Added an image';
    if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) return 'Removed an image';
    return 'Updated an image';
  }
  const label = humanizeKey(key).toLowerCase();
  if (typeof oldValue === 'number' && typeof newValue === 'number' && oldValue !== newValue) {
    return `Changed ${label} from ${oldValue} to ${newValue}`;
  }
  if (Array.isArray(oldValue) && Array.isArray(newValue)) return `Updated ${label}`;
  if (isEmptyValue(oldValue) && !isEmptyValue(newValue)) {
    return `Added ${indefiniteArticle(label)} ${label}`;
  }
  if (!isEmptyValue(oldValue) && isEmptyValue(newValue)) {
    return `Removed ${indefiniteArticle(label)} ${label}`;
  }
  return `Updated ${label}`;
}

/** The fields an edit changed, in words, each once. */
function describeAudit(audit: Audit): string[] {
  const action = auditAction(audit);
  const oldValue = normalizeRecord(audit.old);
  const newValue = normalizeRecord(audit.new);
  const shown = (key: string) => !isHiddenAuditField(audit.type, key);
  let labels: string[];
  if (action !== 'updated') {
    const record = action === 'created' ? newValue : oldValue;
    labels = Object.keys(record)
      .filter((key) => shown(key) && !isRecalculatedAuditField(key) && !isEmptyValue(record[key]))
      .map((key) =>
        action === 'created'
          ? describeFieldChange(key, undefined, record[key])
          : describeFieldChange(key, record[key], undefined),
      );
  } else {
    labels = Array.from(new Set([...Object.keys(oldValue), ...Object.keys(newValue)]))
      .filter((key) => !isMetaField(key) && shown(key))
      .filter((key) => !sameValue(oldValue[key], newValue[key]))
      .map((key) => describeFieldChange(key, oldValue[key], newValue[key]));
  }
  return [...new Set(labels)];
}

export type JsonLine = { text: string; state: 'plain' | 'changed' | 'added' | 'removed' };

/** The whole record as JSON, with the lines of changed fields marked. */
export function auditJsonLines(audit: Audit, side: 'before' | 'after'): JsonLine[] {
  const value = side === 'before' ? audit.old : audit.new;
  if (value === null || value === undefined) return [{ text: 'None', state: 'plain' }];
  const oldValue = normalizeRecord(audit.old);
  const newValue = normalizeRecord(audit.new);
  const stateOf = (key: string): JsonLine['state'] => {
    const before = oldValue[key];
    const after = newValue[key];
    if (isEmptyValue(before) && !isEmptyValue(after)) return side === 'after' ? 'added' : 'plain';
    if (!isEmptyValue(before) && isEmptyValue(after))
      return side === 'before' ? 'removed' : 'plain';
    return sameValue(before, after) ? 'plain' : 'changed';
  };
  let activeKey: string | null = null;
  return (JSON.stringify(value, null, 2) ?? 'None').split('\n').map((text) => {
    const match = text.match(/^ {2}"([^"]+)":/);
    if (match) activeKey = match[1] ?? null;
    return { text, state: activeKey && !isMetaField(activeKey) ? stateOf(activeKey) : 'plain' };
  });
}

function money(value: number): string {
  return value.toLocaleString(undefined, { style: 'currency', currency: 'USD' });
}

function shortDate(value: unknown): string {
  const date = typeof value === 'string' || value instanceof Date ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    : '';
}

type ProductionTask = { id?: string; machineName?: string; op?: number; endedAt?: string | null };

function tasksOf(record: Record<string, unknown>): ProductionTask[] {
  return Array.isArray(record.productionTasks) ? (record.productionTasks as ProductionTask[]) : [];
}

/** Tells one audit as a sentence: what happened, to what, and the numbers that matter. */
export function toActivityEvent(audit: Audit, images: RecordImages): ActivityEvent {
  const o = normalizeRecord(audit.old);
  const n = normalizeRecord(audit.new);
  const action = auditAction(audit);
  const device = audit.device as Audit['device'] | string | null;
  const event: ActivityEvent = {
    id: audit._id,
    audit,
    type: audit.type,
    kind: 'edit',
    time: new Date(audit.timestamp),
    deviceId:
      device && typeof device === 'object' ? String(device._id ?? '') : String(device ?? ''),
    device: getDeviceName(device),
    image: auditImage(audit, images),
    subject: auditSubject(audit),
    detail: '',
    verb: action === 'created' ? 'Added' : action === 'deleted' ? 'Removed' : 'Edited',
    facts: [],
    line: '',
    machine: '',
  };

  if (
    (audit.type === 'tool' || audit.type === 'part') &&
    typeof o.stock === 'number' &&
    typeof n.stock === 'number' &&
    o.stock !== n.stock
  ) {
    const change = n.stock - o.stock;
    const cost = typeof n.cost === 'number' ? n.cost : 0;
    return {
      ...event,
      kind: 'stock',
      verb: change < 0 ? `Took ${-change} from stock` : `Added ${change} to stock`,
      facts: [
        { text: `${change > 0 ? '+' : '−'}${Math.abs(change)}`, tone: change < 0 ? 'down' : 'up' },
        { text: audit.type === 'tool' ? `${n.stock} left` : `${n.stock} on hand` },
        ...(audit.type === 'tool' && change < 0 && cost
          ? [{ text: money(-change * cost), tone: 'cost' as const }]
          : []),
      ],
    };
  }

  if (audit.type === 'job') {
    const detail = stringField(n, 'partNumber') || stringField(n, 'description');
    if (action === 'created') {
      const quantity = typeof n.quantity === 'number' ? n.quantity : null;
      const due = shortDate(n.dueDate);
      return {
        ...event,
        kind: 'job',
        detail,
        verb: 'New job',
        facts: [
          ...(quantity ? [{ text: `${quantity} pcs` }] : []),
          ...(due ? [{ text: `Due ${due}` }] : []),
        ],
      };
    }
    const before = tasksOf(o);
    const after = tasksOf(n);
    const started = after.find((task) => !before.some((other) => other.id === task.id));
    const stopped = after.find(
      (task) => task.endedAt && before.some((other) => other.id === task.id && !other.endedAt),
    );
    const reopened = after.find(
      (task) => !task.endedAt && before.some((other) => other.id === task.id && other.endedAt),
    );
    const task = started ?? stopped ?? reopened;
    if (task) {
      const what = started ? 'started' : stopped ? 'stopped' : 'reopened';
      return {
        ...event,
        kind: 'job',
        detail,
        verb: `Task ${what} on ${task.machineName ?? 'a machine'}`,
        facts: [
          ...(task.op ? [{ text: `Op ${task.op}` }] : []),
          {
            text: what === 'stopped' ? 'Stopped' : 'Started',
            tone: what === 'stopped' ? 'down' : 'up',
          },
        ],
      };
    }
    if (o.status !== n.status) {
      const label = (status: unknown) => STATUS_LABELS[String(status)] ?? String(status ?? '');
      return {
        ...event,
        kind: 'job',
        detail,
        verb: 'Status changed',
        facts: [{ text: `${label(o.status)} → ${label(n.status)}` }],
      };
    }
  }

  if (audit.type === 'schedule') {
    const record = action === 'deleted' ? o : n;
    const op = record.op ? ` op ${record.op}` : '';
    const what = `#${record.jobNumber ?? '?'}${op}`;
    let move = 'edited';
    if (action === 'created') move = `added on ${stringField(n, 'machine')}`;
    else if (action === 'deleted') move = 'taken off the schedule';
    else if (o.machine !== n.machine) move = `→ ${stringField(n, 'machine')}`;
    else if (o.start !== n.start) move = `moved to ${shortDate(n.start)}`;
    else if (o.days !== n.days) move = `${o.days} → ${n.days} days`;
    return {
      ...event,
      kind: 'schedule',
      verb: move,
      line: `${what} ${move}`,
      machine: stringField(record, 'machine'),
    };
  }

  return {
    ...event,
    facts: describeAudit(audit)
      .slice(0, 3)
      .map((text) => ({ text })),
  };
}

const SCHEDULE_RUN_MS = 45 * 60 * 1000;
const EDIT_RUN_MS = 15 * 60 * 1000;

/** What makes two edits alike enough to share a row: the same change to the same kind of record. */
function editSignature(event: ActivityEvent): string {
  return [event.type, event.deviceId, event.verb, ...event.facts.map((fact) => fact.text)].join(
    '|',
  );
}

/**
 * Rolls runs of like changes into one row, newest first: schedule changes from one device close
 * together, and the same edit made to many records (a routing change across parts). Everything
 * else is a row of its own.
 */
export function rollUpActivity(events: ActivityEvent[]): ActivityRow[] {
  const rows: ActivityRow[] = [];
  for (const event of events) {
    const last = rows[rows.length - 1];
    const lastEvent = last?.events[last.events.length - 1];
    const joins =
      last &&
      lastEvent &&
      last.kind === event.kind &&
      lastEvent.deviceId === event.deviceId &&
      lastEvent.time.toDateString() === event.time.toDateString() &&
      ((event.kind === 'schedule' &&
        lastEvent.time.getTime() - event.time.getTime() < SCHEDULE_RUN_MS) ||
        (event.kind === 'edit' &&
          editSignature(lastEvent) === editSignature(event) &&
          lastEvent.time.getTime() - event.time.getTime() < EDIT_RUN_MS));
    if (joins) {
      last.events.push(event);
      continue;
    }
    rows.push({
      id: event.id,
      type: event.type,
      kind: event.kind,
      time: event.time,
      device: event.device,
      events: [event],
    });
  }
  return rows;
}
