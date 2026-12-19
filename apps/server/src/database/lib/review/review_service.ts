import type { Types } from 'mongoose';
import logger from '../../../logger.js';
import HttpError from '../../../server/middleware/httpError.js';
import { emit } from '../../../server/sockets.js';
import type { DeviceDoc } from '../device/device_model.js';
import Job from '../job/job_model.js';
import JobService from '../job/job_service.js';
import Machine from '../machine/machine_model.js';
import Part from '../part/part_model.js';
import PartService from '../part/part_service.js';
import {
  type CycleTimeWarningBase,
  compareWarnings,
  cycleTimeData,
  cycleTimeKey,
  cycleTimeTitle,
  cycleTimeWarning,
  type OpCycleTimes,
  planCycleTimeReview,
  type RunningTaskCycleTimes,
} from './review_cycle_times.js';
import Review, { type ReviewDoc } from './review_model.js';

/** The days of machine time a cycle time review is judged from. */
const CYCLE_TIME_DAYS = 14;
const REFRESH_INTERVAL_MS = 60 * 60 * 1000;
/** After the server starts, so a restart loop doesn't hammer the status app. */
const FIRST_REFRESH_MS = 60 * 1000;
const STATUS_TIMEOUT_MS = 60 * 1000;

let refreshTimer: NodeJS.Timeout | undefined;
let firstTimer: NodeJS.Timeout | undefined;

/** Warnings about running tasks from the last check, kept until the next. */
let warnings: CycleTimeWarning[] = [];
let warningsCheckedAt: Date | null = null;

interface ResolvingDevice {
  deviceId: string;
  displayName: string;
}

function toItem(doc: ReviewDoc): ReviewItem {
  const object = doc.toObject();
  return {
    _id: doc._id.toString(),
    key: object.key,
    kind: object.kind,
    status: object.status,
    source: object.source,
    title: object.title,
    data: object.data,
    resolution: object.resolution ?? null,
    createdAt: object.createdAt.toISOString(),
    updatedAt: object.updatedAt.toISOString(),
    seenAt: object.seenAt.toISOString(),
    resolvedAt: object.resolvedAt?.toISOString() ?? null,
    resolvedByDisplayName: object.resolvedByDisplayName ?? null,
  } as ReviewItem;
}

/** Tells open pages the queue changed, so they reload it and the menu's count. */
function announce(): void {
  emit('reviews');
}

/** The id of the part a review is about, if it is about one. */
function partIdOf(item: ReviewItem): string | null {
  const partId = (item.data as { partId?: unknown }).partId;
  return typeof partId === 'string' && partId ? partId : null;
}

/** New devices first, as someone is waiting on them; then the most counts, then the latest. */
function compareOpen(left: ReviewItem, right: ReviewItem): number {
  if (left.kind !== right.kind) return left.kind === 'device' ? -1 : 1;
  const leftCounts = left.kind === 'cycle-time' ? left.data.counts : 0;
  const rightCounts = right.kind === 'cycle-time' ? right.data.counts : 0;
  return rightCounts - leftCounts || right.updatedAt.localeCompare(left.updatedAt);
}

/** Adds the part each review is about, so the page can show it beside the review. */
async function withParts(items: ReviewItem[]): Promise<ReviewItem[]> {
  const ids = [...new Set(items.map(partIdOf).filter((id): id is string => !!id))];
  if (!ids.length) return items;
  const parts = await Part.find(
    { _id: { $in: ids } },
    { part: 1, revision: 1, description: 1, customer: 1, img: 1, price: 1, derived: 1 },
  )
    .populate<{ customer: { name?: string } | null }>('customer', 'name')
    .lean();
  const byId = new Map(
    parts.map((part): [string, ReviewPart] => [
      part._id.toString(),
      {
        _id: part._id.toString(),
        part: part.part,
        revision: part.revision ?? '',
        description: part.description ?? '',
        customer: part.customer?.name ?? '',
        img: part.img ?? '',
        price: Number(part.price) || 0,
        shopRate: Number(part.derived?.shopRate) || 0,
      },
    ]),
  );
  return items.map((item) => {
    const partId = partIdOf(item);
    return partId ? { ...item, part: byId.get(partId) ?? null } : item;
  });
}

/** Device reviews are an admin's call, so other reviewers neither see nor count them. */
function visibleKinds(isAdmin: boolean): { kind?: { $ne: ReviewKind } } {
  return isAdmin ? {} : { kind: { $ne: 'device' } };
}

/**
 * Open reviews, new devices first and then most counts, or the closed ones, latest first. Only
 * admins get device reviews.
 */
async function list(status: 'open' | 'closed', isAdmin: boolean): Promise<ReviewItem[]> {
  if (status === 'open') {
    const docs = await Review.find({ status: 'open', ...visibleKinds(isAdmin) });
    const items = docs.map(toItem).sort(compareOpen);
    return withParts(items);
  }
  const docs = await Review.find({ status: { $ne: 'open' }, ...visibleKinds(isAdmin) })
    .sort({ resolvedAt: -1, updatedAt: -1 })
    .limit(100);
  return withParts(docs.map(toItem));
}

/**
 * Reviews waiting for an answer, and warnings from the last check: with `departments`, only those
 * on machines in them, as the app bar's department filter shows them.
 */
async function counts(departments: string[] | undefined, isAdmin: boolean): Promise<ReviewCounts> {
  const shown = departments && new Set(departments);
  return {
    open: await Review.countDocuments({ status: 'open', ...visibleKinds(isAdmin) }),
    warnings: shown
      ? warnings.filter((each) => each.departmentId && shown.has(each.departmentId)).length
      : warnings.length,
  };
}

function listWarnings(): ReviewWarnings {
  return { warnings, checkedAt: warningsCheckedAt?.toISOString() ?? null };
}

/**
 * Sets the parts per cycle on a warning's running task, and drops the warning as put right. The
 * next check raises it again if the task's time still doesn't fit.
 */
async function setWarningPartsPerCount(
  key: string,
  partsPerCount: number,
  deviceId: string,
): Promise<ReviewWarnings> {
  const warning = warnings.find((each) => each.key === key);
  if (!warning)
    throw new HttpError(404, 'That warning is gone. Check machines now for the latest.');
  const set = await JobService.setTaskPartsPerCount(
    warning.job,
    warning.taskId,
    partsPerCount,
    deviceId,
  );
  if (!set) throw new HttpError(404, `Job #${warning.job}'s task is gone.`);
  warnings = warnings.filter((each) => each.key !== key);
  announce();
  return listWarnings();
}

/**
 * Adds what the page shows beside each warning: a link to its job, its part's picture, and its
 * machine's department, which the department filter goes by.
 */
async function withWarningDetails(found: CycleTimeWarningBase[]): Promise<CycleTimeWarning[]> {
  if (!found.length) return [];
  const [jobs, parts, machines] = await Promise.all([
    Job.find(
      { jobNumber: { $in: [...new Set(found.map((each) => each.job))] } },
      { jobNumber: 1 },
    ).lean(),
    Part.find({ _id: { $in: [...new Set(found.map((each) => each.partId))] } }, { img: 1 }).lean(),
    // The status app names a task's machine by its name.
    Machine.find(
      { name: { $in: [...new Set(found.map((each) => each.machine))] } },
      { name: 1, department: 1 },
    )
      .populate<{ department: { _id: Types.ObjectId; name: string } | null }>('department', {
        name: 1,
      })
      .lean(),
  ]);
  const jobIds = new Map(jobs.map((job) => [job.jobNumber, job._id.toString()]));
  const images = new Map(parts.map((part) => [part._id.toString(), part.img ?? '']));
  const departments = new Map(machines.map((machine) => [machine.name, machine.department]));
  return found.map((each) => {
    const department = departments.get(each.machine);
    return {
      ...each,
      jobId: jobIds.get(each.job) ?? null,
      image: images.get(each.partId) ?? '',
      departmentId: department?._id.toString() ?? null,
      department: department?.name ?? '',
    };
  });
}

async function findOpen(id: string): Promise<ReviewDoc> {
  const doc = await Review.findById(id);
  if (!doc) throw new HttpError(404, 'Review not found.');
  // A device is approved or blocked from its own card, through the device's settings.
  if (doc.kind === 'device') throw new HttpError(409, 'Approve or block the device instead.');
  if (doc.status !== 'open') throw new HttpError(409, 'This review has already been closed.');
  return doc;
}

function close(
  doc: ReviewDoc,
  status: Exclude<ReviewStatus, 'open'>,
  device: ResolvingDevice | null,
  resolution: unknown = null,
): void {
  doc.status = status;
  doc.resolvedAt = new Date();
  doc.resolvedByDeviceId = device?.deviceId ?? null;
  doc.resolvedByDisplayName = device?.displayName ?? null;
  doc.resolution = resolution;
  const data = doc.data as Partial<CycleTimeReviewData>;
  doc.resolvedAtValue = data.minutesPerCount ?? null;
}

/**
 * Puts a cycle time review right: the op's minutes a part into its part's routing, the parts a
 * cycle onto the job tasks its counts came from, or both. Each is saved as any edit is, so the
 * part's costs follow, and both are audited.
 */
async function applyCycleTime(
  id: string,
  change: CycleTimeResolution,
  device: ResolvingDevice,
): Promise<ReviewItem> {
  if (change.minutes === undefined && change.partsPerCount === undefined) {
    throw new HttpError(400, 'Give the minutes, the parts per cycle, or both.');
  }
  const doc = await findOpen(id);
  const data = doc.data as CycleTimeReviewData;
  const tasks = data.tasks ?? [];
  if (change.partsPerCount !== undefined && !tasks.length) {
    throw new HttpError(409, 'Check machines now first, so the review knows which tasks ran it.');
  }

  if (change.minutes !== undefined) {
    const part = await PartService.findById(data.partId);
    if (!part) throw new HttpError(404, 'The part is gone.');
    const routing = part.routing ?? [];
    const index = routing.findIndex((operation) => String(operation._id) === data.routingId);
    if (index < 0) throw new HttpError(409, 'The op is no longer on the part’s routing.');
    const operation: RoutingOperation = {
      ...(routing[index] as RoutingOperation),
      time: change.minutes,
      noCycleTime: false,
    };
    const nextRouting = routing.map((entry, at) => (at === index ? operation : entry));
    await PartService.update({ ...part, routing: nextRouting }, device.deviceId, {
      preserveManagedMediaFields: true,
    });
  }
  if (change.partsPerCount !== undefined) {
    for (const task of tasks) {
      await JobService.setTaskPartsPerCount(
        task.job,
        task.taskId,
        change.partsPerCount,
        device.deviceId,
      );
    }
  }

  close(doc, 'applied', device, change);
  await doc.save();
  announce();
  return toItem(doc);
}

async function dismiss(
  id: string,
  device: ResolvingDevice,
  reason?: ReviewDismissReason,
): Promise<ReviewItem> {
  const doc = await findOpen(id);
  close(doc, 'dismissed', device, reason ? ({ reason } satisfies CycleTimeResolution) : null);
  await doc.save();
  announce();
  return toItem(doc);
}

/** Opens a closed review again, such as one dismissed by mistake. */
async function reopen(id: string): Promise<ReviewItem> {
  const doc = await Review.findById(id);
  if (!doc) throw new HttpError(404, 'Review not found.');
  if (doc.kind === 'device') {
    throw new HttpError(409, 'Change the device in Settings, Devices instead.');
  }
  doc.status = 'open';
  doc.resolvedAt = null;
  doc.resolvedByDeviceId = null;
  doc.resolvedByDisplayName = null;
  doc.resolution = null;
  doc.resolvedAtValue = null;
  await doc.save();
  announce();
  return toItem(doc);
}

function deviceReviewKey(deviceDbId: string) {
  return `device:${deviceDbId}`;
}

/** Raises a newly registered device for an admin to approve. */
async function raiseDeviceReview(device: DeviceDoc): Promise<void> {
  const id = device._id.toString();
  const data: DeviceReviewData = {
    deviceId: id,
    displayName: device.displayName,
    deviceType: device.deviceType,
    ip: device.lastIp ?? null,
    userAgent: device.lastUserAgent ?? null,
  };
  await Review.updateOne(
    { key: deviceReviewKey(id) },
    {
      $set: {
        status: 'open',
        title: `New device: ${device.displayName}`,
        data,
        seenAt: new Date(),
      },
      $setOnInsert: { kind: 'device', source: 'registration' },
    },
    { upsert: true },
  );
  announce();
}

/**
 * Closes a device's review once an admin approves it (applied) or blocks it (dismissed), from
 * the review card or from Settings, with the name it was approved under. Nothing happens if it
 * has none open.
 */
async function closeDeviceReview(
  deviceDbId: string,
  approved: boolean,
  device: ResolvingDevice,
  displayName?: string,
): Promise<void> {
  const doc = await Review.findOne({ key: deviceReviewKey(deviceDbId), status: 'open' });
  if (!doc) return;
  // The review keeps the name it registered with; a new one given on approval is kept beside it.
  const registeredAs = (doc.data as DeviceReviewData).displayName;
  const renamed = approved && displayName && displayName !== registeredAs;
  close(doc, approved ? 'applied' : 'dismissed', device, {
    approved,
    ...(renamed ? { displayName } : {}),
  } satisfies DeviceReviewResolution);
  await doc.save();
  announce();
}

/**
 * Ops summed from ended tasks, and the tasks still running. A status app older than the split
 * gives no running tasks, so nothing is warned about or taken back.
 */
async function fetchCycleTimes(
  baseUrl: string,
): Promise<{ ops: OpCycleTimes[]; running: RunningTaskCycleTimes[] }> {
  const url = new URL('api/stats/cycle-times', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  url.searchParams.set('days', String(CYCLE_TIME_DAYS));
  const response = await fetch(url, { signal: AbortSignal.timeout(STATUS_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`the status app answered ${response.status}`);
  const body = (await response.json()) as {
    ops?: OpCycleTimes[];
    running?: RunningTaskCycleTimes[];
  };
  return {
    ops: Array.isArray(body.ops) ? body.ops : [],
    running: Array.isArray(body.running) ? body.running : [],
  };
}

/** Brings the cycle time reviews up to date with what the machines have taken lately. */
async function refreshCycleTimes(): Promise<ReviewRefreshResult> {
  const baseUrl = process.env.STATUS_API_URL;
  if (!baseUrl)
    throw new HttpError(503, 'STATUS_API_URL is not set, so cycle times can’t be read.');
  const { ops, running } = await fetchCycleTimes(baseUrl);
  const result: ReviewRefreshResult = {
    created: 0,
    updated: 0,
    reopened: 0,
    resolved: 0,
    withdrawn: 0,
    warnings: 0,
  };
  const now = new Date();

  const existing = await Review.find({ key: { $in: ops.map(cycleTimeKey) } });
  const byKey = new Map(existing.map((doc) => [doc.key, doc]));
  for (const op of ops) {
    const key = cycleTimeKey(op);
    const doc = byKey.get(key) ?? null;
    const plan = planCycleTimeReview(doc, op);
    if (plan === 'none') continue;

    if (plan === 'create') {
      await Review.create({
        key,
        kind: 'cycle-time',
        source: 'machine-status',
        title: cycleTimeTitle(op),
        data: cycleTimeData(op),
        seenAt: now,
      });
      result.created++;
      continue;
    }
    if (!doc) continue;

    if (plan === 'resolve') {
      close(doc, 'resolved', null);
      doc.data = { ...(doc.data as CycleTimeReviewData), ...cycleTimeData(op) };
      result.resolved++;
    } else {
      if (plan === 'reopen') {
        doc.status = 'open';
        doc.resolvedAt = null;
        doc.resolvedByDeviceId = null;
        doc.resolvedByDisplayName = null;
        doc.resolution = null;
        doc.resolvedAtValue = null;
        result.reopened++;
      } else {
        result.updated++;
      }
      doc.title = cycleTimeTitle(op);
      doc.data = cycleTimeData(op);
    }
    doc.seenAt = now;
    doc.markModified('data');
    await doc.save();
  }

  // An open review whose op now only has tasks still running goes back to being a warning, and
  // is raised again once they end. It has no answer yet, so nothing is lost.
  const endedKeys = new Set(ops.map(cycleTimeKey));
  const runningOnly = [...new Set(running.map(cycleTimeKey))].filter((key) => !endedKeys.has(key));
  if (runningOnly.length) {
    const { deletedCount } = await Review.deleteMany({ key: { $in: runningOnly }, status: 'open' });
    result.withdrawn = deletedCount;
  }

  const before = warnings.map((each) => `${each.kind} ${each.key}`).join();
  warnings = await withWarningDetails(
    running
      .map(cycleTimeWarning)
      .filter((each): each is CycleTimeWarningBase => each !== null)
      .sort(compareWarnings),
  );
  warningsCheckedAt = now;
  result.warnings = warnings.length;
  const warningsChanged = warnings.map((each) => `${each.kind} ${each.key}`).join() !== before;

  if (result.created || result.reopened || result.resolved || result.withdrawn || warningsChanged) {
    announce();
  }
  return result;
}

async function refreshQuietly(): Promise<void> {
  try {
    const result = await refreshCycleTimes();
    if (result.created || result.reopened || result.resolved || result.withdrawn) {
      logger.info(
        `Cycle time reviews: ${result.created} new, ${result.reopened} reopened, ${result.resolved} resolved, ${result.withdrawn} back to warnings.`,
      );
    }
  } catch (error) {
    logger.warn(`Could not refresh the cycle time reviews: ${(error as Error).message}`);
  }
}

/** Refreshes the cycle time reviews now and then, if the status app's address is set. */
function startRefreshing(): void {
  if (!process.env.STATUS_API_URL) {
    logger.info('STATUS_API_URL is not set, so cycle time reviews are not raised.');
    return;
  }
  firstTimer = setTimeout(() => void refreshQuietly(), FIRST_REFRESH_MS);
  refreshTimer = setInterval(() => void refreshQuietly(), REFRESH_INTERVAL_MS);
}

function stopRefreshing(): void {
  clearTimeout(firstTimer);
  clearInterval(refreshTimer);
}

export default {
  list,
  counts,
  listWarnings,
  setWarningPartsPerCount,
  applyCycleTime,
  dismiss,
  reopen,
  raiseDeviceReview,
  closeDeviceReview,
  refreshCycleTimes,
  startRefreshing,
  stopRefreshing,
};
