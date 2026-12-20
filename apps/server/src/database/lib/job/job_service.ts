import { HttpError } from '@repo/utilities/errors';
import { hasIncompleteMachineDashboardPartData } from '@repo/utilities/parts';
import { isValidObjectId, type Types } from 'mongoose';
import { emit } from '../../../server/sockets.js';
import { getEntityIdOrNull } from '../../../utilities/entities.js';
import escapeRegExp from '../../../utilities/escapeRegExp.js';
import { normalizeText } from '../../../utilities/normalizeText.js';
import { clampLimit, clampOffset } from '../../../utilities/pagination.js';
import { getSortDirection } from '../../../utilities/sorting.js';
import AuditService from '../audit/audit_service.js';
import Customer from '../customer/customer_model.js';
import Machine from '../machine/index.js';
import type { MachineDoc } from '../machine/machine_model.js';
import Part from '../part/part_model.js';
import ScheduleService from '../schedule/schedule_service.js';
import SequenceService from '../sequence/sequence_service.js';
import Job, { type JobDoc } from './job_model.js';

/** A job change the shop's rules don't allow; answered as a 400. */
export class JobValidationError extends HttpError {
  constructor(message: string) {
    super(400, message);
    this.name = 'JobValidationError';
  }
}

/** A change to a job that no longer exists; answered as a 404. */
export class JobNotFoundError extends HttpError {
  constructor(message: string) {
    super(404, message);
    this.name = 'JobNotFoundError';
  }
}

function normalizeDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;

  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function normalizeQty(value: unknown): number {
  return Math.max(0, Number(value) || 0);
}

function normalizeActualProductionQty(value: unknown): number | null {
  if (value == null || value === '') return null;

  const qty = Number(value);
  if (!Number.isInteger(qty) || qty < 0) {
    throw new JobValidationError(
      'Actual production quantity must be a whole number of at least 0.',
    );
  }

  return qty;
}

function normalizePriority(value: unknown): JobPriority {
  return value === 'low' || value === 'rush' ? value : 'normal';
}

function normalizeStatus(value: unknown): JobStatus {
  if (value === 'closed') return 'closed';
  if (value === 'machining_complete') return 'machining_complete';
  if (value === 'in_process') return 'in_process';
  return 'open';
}

/** Parts a count as given: a whole number from 1, or undefined when not given or not one. */
function normalizePartsPerCount(value: unknown): number | undefined {
  const parts = Number(value);
  return Number.isInteger(parts) && parts >= 1 && parts <= 1000 ? parts : undefined;
}

function normalizeProductionTasks(
  tasks: JobProductionTask[] | undefined,
  fallbackTasks: JobProductionTask[] = [],
): JobProductionTask[] {
  const sourceTasks = Array.isArray(tasks) ? tasks : fallbackTasks;
  // A save that leaves a task's parts per cycle out, such as from a page loaded before it was kept,
  // keeps the one it had.
  const keptPartsPerCount = new Map(fallbackTasks.map((task) => [task.id, task.partsPerCount]));

  return sourceTasks.map((task) => {
    const id = normalizeText(task.id);
    const machineId = normalizeText(task.machineId);
    const machineName = normalizeText(task.machineName);
    const startedAt = normalizeDate(task.startedAt);

    if (!id) {
      throw new JobValidationError('Production task id is required.');
    }
    if (!machineId) {
      throw new JobValidationError(`Production task ${id} is missing a machine id.`);
    }
    if (!machineName) {
      throw new JobValidationError(`Production task ${id} is missing a machine name.`);
    }
    if (!startedAt) {
      throw new JobValidationError(`Production task ${id} is missing a valid start timestamp.`);
    }

    const runs = normalizeProductionTaskRuns(id, task.runs);
    const partsPerCount =
      normalizePartsPerCount(task.partsPerCount) ??
      normalizePartsPerCount(keptPartsPerCount.get(id));

    return {
      id,
      machineId,
      machineName,
      machineType: task.machineType,
      ...normalizeProductionTaskOperation(task),
      startedAt: runs?.[0]?.startedAt ?? startedAt,
      endedAt: runs ? (runs[runs.length - 1]?.endedAt ?? null) : normalizeDate(task.endedAt),
      ...(runs ? { runs } : {}),
      ...(partsPerCount ? { partsPerCount } : {}),
    };
  });
}

function normalizeProductionTaskOperation(task: JobProductionTask) {
  const op = Number(task.op);
  if (!Number.isInteger(op) || op <= 0) return {};

  return { op, operation: task.operation?.trim() || null };
}

function normalizeProductionTaskRuns(taskId: string, runs: JobProductionTaskRun[] | undefined) {
  if (!Array.isArray(runs) || !runs.length) return undefined;

  return runs.map((run, index) => {
    const startedAt = normalizeDate(run.startedAt);
    const endedAt = normalizeDate(run.endedAt);

    if (!startedAt) {
      throw new JobValidationError(
        `Production task ${taskId} run ${index + 1} is missing a valid start timestamp.`,
      );
    }
    if (!endedAt && index < runs.length - 1) {
      throw new JobValidationError(
        `Production task ${taskId} run ${index + 1} must be ended before a later run.`,
      );
    }

    return { startedAt, endedAt };
  });
}

function normalizeShipmentSchedule(
  schedule: JobShipmentScheduleEntry[] | undefined,
  totalQty: number,
): JobShipmentScheduleEntry[] {
  if (!Array.isArray(schedule) || !schedule.length) return [];

  let allocatedQty = 0;

  return schedule.map((entry, index) => {
    const shipDate = normalizeDate(entry.shipDate);
    if (!shipDate) {
      throw new JobValidationError(`Shipment schedule entry ${index + 1} is missing a valid date.`);
    }

    const isLastEntry = index === schedule.length - 1;
    if (isLastEntry) {
      const remainingQty = totalQty - allocatedQty;
      if (remainingQty < 1) {
        throw new JobValidationError('Shipment schedule quantities exceed the job quantity.');
      }

      return {
        shipDate,
        qty: remainingQty,
        po: normalizeText(entry.po),
        lineId: normalizeText(entry.lineId),
      };
    }

    const qty = Math.trunc(Number(entry.qty) || 0);
    if (qty < 1) {
      throw new JobValidationError(
        `Shipment schedule entry ${index + 1} must have a quantity of at least 1.`,
      );
    }

    allocatedQty += qty;
    if (allocatedQty >= totalQty) {
      throw new JobValidationError(
        'Shipment schedule quantities before the final shipment must leave a remainder.',
      );
    }

    return {
      shipDate,
      qty,
      po: normalizeText(entry.po),
      lineId: normalizeText(entry.lineId),
    };
  });
}

function normalizeShipmentRecords(
  records: JobShipmentRecord[] | undefined,
  totalQty: number,
  fallbackRecords: JobShipmentRecord[] = [],
): JobShipmentRecord[] {
  const sourceRecords = Array.isArray(records) ? records : fallbackRecords;
  let totalShippedQty = 0;

  return sourceRecords.map((record, index) => {
    const id = normalizeText(record.id);
    const shippedAt = normalizeDate(record.shippedAt);
    const qty = Math.trunc(Number(record.qty) || 0);

    if (!id) {
      throw new JobValidationError(`Shipment record ${index + 1} is missing an id.`);
    }
    if (!shippedAt) {
      throw new JobValidationError(`Shipment record ${index + 1} is missing a valid date.`);
    }
    if (qty < 1) {
      throw new JobValidationError(
        `Shipment record ${index + 1} must have a quantity of at least 1.`,
      );
    }

    totalShippedQty += qty;
    if (totalShippedQty > totalQty) {
      throw new JobValidationError('Recorded shipments cannot exceed the job quantity.');
    }

    return {
      id,
      shippedAt,
      qty,
      po: normalizeText(record.po),
      lineId: normalizeText(record.lineId),
    };
  });
}

function hasOpenProductionTasks(tasks: JobProductionTask[]) {
  return tasks.some((task) => !task.endedAt);
}

/** The parts per cycle the part's latest task for an op was set to, or 1 if none was. */
async function lastPartsPerCount(partId: string, op: number | null): Promise<number> {
  if (!isValidObjectId(partId)) return 1;
  const jobs = await Job.find(
    {
      part: partId,
      productionTasks: { $elemMatch: { op: op ?? null, partsPerCount: { $gte: 1 } } },
    },
    { productionTasks: 1 },
  ).lean();
  let latest: { at: number; parts: number } | null = null;
  for (const job of jobs) {
    for (const task of job.productionTasks ?? []) {
      const parts = normalizePartsPerCount(task.partsPerCount);
      if ((task.op ?? null) !== op || !parts) continue;
      const at = new Date(task.startedAt).valueOf();
      if (!latest || at > latest.at) latest = { at, parts };
    }
  }
  return latest?.parts ?? 1;
}

/**
 * Gives each task just started that doesn't say its parts per cycle the one the part's last task for
 * the same op used, as a setup is usually used again; 1 when there is none.
 */
async function withStartingPartsPerCount(
  tasks: JobProductionTask[],
  fallbackTasks: JobProductionTask[],
  partId: string,
): Promise<JobProductionTask[]> {
  const existing = new Set(fallbackTasks.map((task) => task.id));
  const started = new Set(tasks.filter((task) => !existing.has(task.id) && !task.partsPerCount));
  if (!started.size) return tasks;
  const byOp = new Map<number | null, number>();
  for (const task of started) {
    const op = task.op ?? null;
    if (!byOp.has(op)) byOp.set(op, await lastPartsPerCount(partId, op));
  }
  return tasks.map((task) =>
    started.has(task) ? { ...task, partsPerCount: byOp.get(task.op ?? null) ?? 1 } : task,
  );
}

function hasAddedProductionTasks(
  tasks: JobProductionTask[],
  fallbackTasks: JobProductionTask[] = [],
) {
  const existingTaskIds = new Set(fallbackTasks.map((task) => task.id));
  return tasks.some((task) => !existingTaskIds.has(task.id));
}

function currentDateOnlyValue() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0));
}

async function buildPayload(
  data: JobCreate | JobUpdate,
  jobNumber: number,
  fallbackProductionTasks: JobProductionTask[] = [],
  fallbackShipmentRecords: JobShipmentRecord[] = [],
  previousStatus?: JobStatus,
  fallbackActualProductionQty?: number | null,
  previousPartId?: string | null,
): Promise<Omit<Job, '_id' | 'createdAt' | 'updatedAt'>> {
  const customerId = getEntityIdOrNull(data.customer);
  const partId = getEntityIdOrNull(data.part);

  if (!customerId || !isValidObjectId(customerId)) {
    throw new JobValidationError('Invalid customer id provided for job.');
  }
  if (!partId || !isValidObjectId(partId)) {
    throw new JobValidationError('Invalid part id provided for job.');
  }

  const [customer, part] = await Promise.all([
    Customer.findById(customerId),
    Part.findById(partId, {
      customer: 1,
      part: 1,
      description: 1,
      revision: 1,
      subComponentIds: 1,
    }),
  ]);

  if (!customer) throw new JobValidationError(`Missing customer document id: ${customerId}`);
  if (!part) throw new JobValidationError(`Missing part document id: ${partId}`);

  const partCustomerId = getEntityIdOrNull(part.customer);
  if (!partCustomerId || partCustomerId !== customerId) {
    throw new JobValidationError('Selected part does not belong to the selected customer.');
  }

  // Jobs are made for the parts that go into an assembly, not the assembly. Jobs already made for
  // one stay editable so they can be shipped and closed.
  if (partId !== previousPartId && part.subComponentIds?.length) {
    throw new JobValidationError(
      'Jobs cannot be made for an assembly. Make jobs for its sub-components instead.',
    );
  }

  const qty = normalizeQty(data.qty);
  if (qty < 1) throw new JobValidationError('Job quantity must be at least 1.');
  const actualProductionQty =
    data.actualProductionQty === undefined
      ? (fallbackActualProductionQty ?? null)
      : normalizeActualProductionQty(data.actualProductionQty);
  const shipmentSchedule = normalizeShipmentSchedule(data.shipmentSchedule, qty);
  const shipmentRecords = normalizeShipmentRecords(
    data.shipmentRecords,
    qty,
    fallbackShipmentRecords,
  );

  const requestedStatus = normalizeStatus(data.status);
  const productionTasks = await withStartingPartsPerCount(
    normalizeProductionTasks(data.productionTasks, fallbackProductionTasks),
    fallbackProductionTasks,
    partId,
  );
  const addedProductionTasks = hasAddedProductionTasks(productionTasks, fallbackProductionTasks);

  if (previousStatus === 'closed' && addedProductionTasks) {
    throw new JobValidationError('Cannot add production tasks to a closed job.');
  }

  if (requestedStatus === 'closed' && hasOpenProductionTasks(productionTasks)) {
    throw new JobValidationError('All production tasks must be ended before closing the job.');
  }
  if (requestedStatus === 'machining_complete' && hasOpenProductionTasks(productionTasks)) {
    throw new JobValidationError(
      'All production tasks must be ended before marking the job as machining complete.',
    );
  }
  if (requestedStatus === 'machining_complete' && actualProductionQty === null) {
    throw new JobValidationError(
      'Actual production quantity is required before marking the job as machining complete.',
    );
  }

  const status =
    addedProductionTasks && requestedStatus !== 'closed' ? 'in_process' : requestedStatus;
  const startedOn =
    status === 'in_process'
      ? (normalizeDate(data.startedOn) ?? currentDateOnlyValue())
      : normalizeDate(data.startedOn);
  const completedOn = status === 'closed' ? (normalizeDate(data.completedOn) ?? new Date()) : null;
  const materialOrderedOn = normalizeDate(data.materialOrderedOn);
  const materialOnHandOn = normalizeDate(data.materialOnHandOn);

  return {
    jobNumber,
    customer: customerId,
    part: partId,
    qty,
    actualProductionQty,
    status,
    dueDate: shipmentSchedule[0]?.shipDate ?? normalizeDate(data.dueDate),
    startedOn,
    completedOn,
    materialOrderedOn,
    materialOnHandOn,
    customerPo: normalizeText(data.customerPo),
    priority: normalizePriority(data.priority),
    notes: normalizeText(data.notes),
    customerName: customer.name,
    partNumber: part.part ?? '',
    partDescription: part.description ?? '',
    partRevision: normalizeText(part.revision),
    shipmentSchedule,
    shipmentRecords,
    productionTasks,
  };
}

function buildListFilter(query: JobListQuery): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (Number.isInteger(query.jobNumber) && Number(query.jobNumber) > 0) {
    filter.jobNumber = Number(query.jobNumber);
  }
  if (query.customer && isValidObjectId(query.customer)) filter.customer = query.customer;
  if (query.part && isValidObjectId(query.part)) filter.part = query.part;
  if (query.status === 'not_closed') {
    filter.status = { $ne: 'closed' };
  }
  if (
    query.status === 'open' ||
    query.status === 'in_process' ||
    query.status === 'machining_complete' ||
    query.status === 'closed'
  ) {
    filter.status = query.status;
  }

  const dueDate: Record<string, Date> = {};
  const dueAfter = normalizeDate(query.dueAfter);
  const dueBefore = normalizeDate(query.dueBefore);
  if (dueAfter) dueDate.$gte = dueAfter;
  if (dueBefore) dueDate.$lte = dueBefore;
  if (Object.keys(dueDate).length) filter.dueDate = dueDate;

  const search = normalizeText(query.search);
  if (search) {
    const regex = { $regex: escapeRegExp(search), $options: 'i' };
    const numericJobNumber = /^\d+$/.test(search) ? Number(search) : null;

    filter.$or = [
      { customerPo: regex },
      { customerName: regex },
      { partNumber: regex },
      { partDescription: regex },
      { partRevision: regex },
      { notes: regex },
      ...(numericJobNumber ? [{ jobNumber: numericJobNumber }] : []),
    ];
  }

  // A PO or line ID is matched whole, in any case, against the job's PO and its planned and
  // recorded shipments'.
  const and: Record<string, unknown>[] = [];
  const exactly = (text: string) => ({ $regex: `^${escapeRegExp(text)}$`, $options: 'i' });
  const po = normalizeText(query.po);
  if (po) {
    and.push({
      $or: [
        { customerPo: exactly(po) },
        { 'shipmentSchedule.po': exactly(po) },
        { 'shipmentRecords.po': exactly(po) },
      ],
    });
  }
  const lineId = normalizeText(query.lineId);
  if (lineId) {
    and.push({
      $or: [
        { 'shipmentSchedule.lineId': exactly(lineId) },
        { 'shipmentRecords.lineId': exactly(lineId) },
      ],
    });
  }
  if (and.length) filter.$and = and;

  return filter;
}

const validSortFields = new Set([
  'jobNumber',
  'partNumber',
  'customerName',
  'qty',
  'status',
  'priority',
  'dueDate',
  'completedOn',
  'customerPo',
]);

function getSortField(query: JobListQuery): string {
  return query.sort && validSortFields.has(query.sort) ? query.sort : 'jobNumber';
}

function currentRunStartedAt(task: JobProductionTask) {
  return task.runs?.[task.runs.length - 1]?.startedAt ?? task.startedAt;
}

function normalizeTaskTimestamp(value: string | Date | null | undefined) {
  if (!value) return 0;
  const date = value instanceof Date ? value : new Date(value);
  const time = date.getTime();
  return Number.isNaN(time) ? 0 : time;
}

function toMachineDashboardPartSummary(
  partNumber?: string | null,
  partDescription?: string | null,
) {
  const normalizedPartNumber = normalizeText(partNumber);
  const normalizedPartDescription = normalizeText(partDescription);

  if (normalizedPartNumber && normalizedPartDescription) {
    return `${normalizedPartNumber} / ${normalizedPartDescription}`;
  }

  return normalizedPartNumber || normalizedPartDescription;
}

function extractPartImage(value: unknown) {
  if (!value || typeof value !== 'object' || !('img' in value)) return null;

  const imageValue = value.img;
  return typeof imageValue === 'string' && imageValue.trim() ? imageValue.trim() : null;
}

function extractPartCostData(
  value: unknown,
): Parameters<typeof hasIncompleteMachineDashboardPartData>[0] {
  if (!value || typeof value !== 'object') return null;

  if (
    'price' in value ||
    'derived' in value ||
    'subComponentIds' in value ||
    'routing' in value ||
    'additionalCosts' in value ||
    'customerSuppliedMaterial' in value ||
    'material' in value
  ) {
    return value as Parameters<typeof hasIncompleteMachineDashboardPartData>[0];
  }

  return null;
}

function extractPartText(value: unknown, field: 'part' | 'description') {
  if (!value || typeof value !== 'object' || !(field in value)) return null;

  const fieldValue = (value as Record<string, unknown>)[field];
  return typeof fieldValue === 'string' && fieldValue.trim() ? fieldValue.trim() : null;
}

function getMachineDashboardPartHasIncompleteData(value: unknown) {
  return hasIncompleteMachineDashboardPartData(extractPartCostData(value));
}

function getMachineDepartmentName(value: MachineDoc['department']): string {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if ('name' in value && typeof value.name === 'string') return value.name.trim();
  return '';
}

async function listMachineDashboard(): Promise<MachineJobDashboardResponse> {
  const [machines, jobs, booked] = await Promise.all([
    Machine.find().populate('department').sort({ name: 1 }),
    Job.find({ status: 'in_process' })
      .populate('part', {
        part: 1,
        description: 1,
        img: 1,
        price: 1,
        routing: 1,
        additionalCosts: 1,
        material: 1,
        customerSuppliedMaterial: 1,
        subComponentIds: 1,
        hasSubComponents: 1,
        'derived.directParentCount': 1,
        'derived.hasIncompleteSubComponentCosts': 1,
      })
      .sort({ dueDate: 1, jobNumber: -1 }),
    ScheduleService.bookedToday(),
  ]);

  const activeJobsByMachineId = new Map<
    string,
    Array<{
      task: JobProductionTask;
      job: Pick<
        Job,
        '_id' | 'jobNumber' | 'qty' | 'dueDate' | 'partNumber' | 'partDescription' | 'priority'
      > & {
        partId: string | null;
        partImage: string | null;
        partHasIncompleteData: boolean;
      };
    }>
  >();

  for (const job of jobs) {
    const openTasks = (job.productionTasks ?? []).filter((task) => !task.endedAt);
    for (const task of openTasks) {
      const existingEntries = activeJobsByMachineId.get(task.machineId) ?? [];
      existingEntries.push({
        task,
        job: {
          _id: job._id.toString(),
          jobNumber: job.jobNumber,
          qty: job.qty,
          dueDate: job.dueDate,
          priority: job.priority,
          partId: getEntityIdOrNull(job.part),
          partNumber: extractPartText(job.part, 'part') ?? job.partNumber,
          partDescription: extractPartText(job.part, 'description') ?? job.partDescription,
          partImage: extractPartImage(job.part),
          partHasIncompleteData: getMachineDashboardPartHasIncompleteData(job.part),
        },
      });
      activeJobsByMachineId.set(task.machineId, existingEntries);
    }
  }

  const active: MachineJobDashboardRow[] = [];
  const idle: MachineJobDashboardRow[] = [];

  for (const machine of machines) {
    const machineId = machine._id.toString();
    const machineName = machine.displayName?.trim() || machine.name;
    const activeEntries = activeJobsByMachineId.get(machineId) ?? [];
    const booking = booked.get(machineId);
    const scheduled = {
      scheduledJobId: booking?.jobId ?? null,
      scheduledJobNumber: booking?.jobNumber ?? null,
    };

    if (activeEntries.length) {
      const sortedEntries = [...activeEntries].sort(
        (left, right) =>
          normalizeTaskTimestamp(currentRunStartedAt(right.task)) -
          normalizeTaskTimestamp(currentRunStartedAt(left.task)),
      );

      for (const activeEntry of sortedEntries) {
        active.push({
          machineId,
          machineName,
          machineType: machine.type,
          department: getMachineDepartmentName(machine.department),
          location: machine.location,
          hasInProcessJob: true,
          priority: activeEntry.job.priority ?? 'normal',
          taskId: activeEntry.task.id,
          taskStartedAt: currentRunStartedAt(activeEntry.task),
          taskOp: activeEntry.task.op ?? null,
          jobId: activeEntry.job._id,
          jobNumber: activeEntry.job.jobNumber,
          qty: activeEntry.job.qty,
          dueDate: activeEntry.job.dueDate ?? null,
          partId: activeEntry.job.partId ?? null,
          partNumber: activeEntry.job.partNumber ?? null,
          partDescription: activeEntry.job.partDescription ?? null,
          partImage: activeEntry.job.partImage ?? null,
          partHasIncompleteData: activeEntry.job.partHasIncompleteData,
          partSummary: toMachineDashboardPartSummary(
            activeEntry.job.partNumber,
            activeEntry.job.partDescription,
          ),
          ...scheduled,
          // Running a job that isn't today's booking, including when nothing is booked today.
          scheduleMismatch: activeEntry.job._id !== booking?.jobId,
        });
      }
    } else {
      idle.push({
        machineId,
        machineName,
        machineType: machine.type,
        department: getMachineDepartmentName(machine.department),
        location: machine.location,
        hasInProcessJob: false,
        priority: null,
        jobId: null,
        jobNumber: null,
        qty: null,
        dueDate: null,
        partId: null,
        partNumber: null,
        partDescription: null,
        partImage: null,
        partHasIncompleteData: false,
        partSummary: '',
        ...scheduled,
        scheduleMismatch: false,
      });
    }
  }

  return { active, idle };
}

async function list(query: JobListQuery = {}): Promise<JobListResponse> {
  const filter = buildListFilter(query);
  // Jobs whose part has a routing op in one of the departments; ids that aren't any match none.
  if (query.departments !== undefined) {
    const departments = query.departments
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean);
    const partIds = await Part.distinct('_id', { 'routing.department': { $in: departments } });
    filter.$and = [
      ...((filter.$and as Record<string, unknown>[] | undefined) ?? []),
      { part: { $in: partIds } },
    ];
  }
  const limit = clampLimit(query.limit, 50, 200);
  const offset = clampOffset(query.offset);
  const sortField = getSortField(query);
  const sortDirection = getSortDirection(query.order);

  const [items, total, matchingJobs] = await Promise.all([
    Job.find(filter)
      .populate('customer')
      .populate('part')
      .sort({ [sortField]: sortDirection, createdAt: -1 })
      .skip(offset)
      .limit(limit),
    Job.countDocuments(filter),
    Job.find(filter).populate('part'),
  ]);

  const totalValue = matchingJobs.reduce((sum, job) => {
    const populatedPart =
      job.part && typeof job.part === 'object' ? (job.part as { price?: number }) : null;
    const partPrice = Number(populatedPart?.price) || 0;
    const qty = Number(job.qty) || 0;
    return sum + qty * partPrice;
  }, 0);

  return {
    items: items as unknown as Job[],
    total,
    totalValue,
    limit,
    offset,
    hasMore: offset + items.length < total,
  };
}

async function listHistoryByPart(
  partId: string,
  query: Pick<JobListQuery, 'sort' | 'order' | 'limit' | 'offset'> = {},
): Promise<JobHistoryListResponse> {
  const filter = { part: partId };
  const limit = clampLimit(query.limit, 50, 200);
  const offset = clampOffset(query.offset);
  const sortField = getSortField(query as JobListQuery);
  const sortDirection = getSortDirection((query as JobListQuery).order);

  const [items, total] = await Promise.all([
    Job.find(filter)
      .populate('customer')
      .populate('part')
      .sort({ [sortField]: sortDirection, createdAt: -1 })
      .skip(offset)
      .limit(limit),
    Job.countDocuments(filter),
  ]);

  return {
    items: items as unknown as Job[],
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  };
}

async function findById(id: string): Promise<JobDoc | null> {
  return Job.findById(id).populate('customer').populate('part');
}

async function create(data: JobCreate, deviceId: string): Promise<JobDoc> {
  const jobNumber = await SequenceService.nextValue('jobs');
  const job = new Job(await buildPayload(data, jobNumber));
  await job.save();

  const createdJob = await findById(job._id.toString());
  if (!createdJob) throw new Error(`Unable to load created job document id: ${job._id}`);

  await AuditService.addJobAudit(null, createdJob, deviceId);
  emit('job', createdJob);
  return createdJob;
}

async function update(data: JobUpdate, deviceId: string): Promise<JobDoc> {
  const oldJob = await findById(data._id);
  if (!oldJob) throw new JobNotFoundError(`Missing job document id: ${data._id}`);

  const payload = await buildPayload(
    data,
    oldJob.jobNumber,
    oldJob.productionTasks ?? [],
    oldJob.shipmentRecords ?? [],
    oldJob.status,
    oldJob.actualProductionQty,
    getEntityIdOrNull(oldJob.part),
  );
  const updatedJob = await Job.findByIdAndUpdate(data._id, payload, {
    returnDocument: 'after',
  })
    .populate('customer')
    .populate('part');

  if (!updatedJob) throw new Error(`Unable to update job document id: ${data._id}`);

  await AuditService.addJobAudit(oldJob, updatedJob, deviceId);
  emit('job', updatedJob);
  return updatedJob;
}

async function remove(id: string, deviceId: string): Promise<boolean> {
  const oldJob = await findById(id);
  const result = await Job.findByIdAndDelete(id);
  if (!result) return false;

  await AuditService.addJobAudit(oldJob, null, deviceId);
  await ScheduleService.removeByJob(id, deviceId);
  emit('jobDeleted', { id });
  return true;
}

/**
 * Sets how many parts each machine count stands for on one of a job's tasks, as a cycle time
 * review does. Audited as any edit to the job is. False when the job or task is gone.
 */
async function setTaskPartsPerCount(
  jobNumber: number,
  taskId: string,
  partsPerCount: number,
  deviceId: string,
): Promise<boolean> {
  const oldJob = await Job.findOne({ jobNumber }).populate('customer').populate('part');
  if (!oldJob?.productionTasks?.some((task) => task.id === taskId)) return false;
  const updatedJob = await Job.findOneAndUpdate(
    { _id: oldJob._id, 'productionTasks.id': taskId },
    { $set: { 'productionTasks.$.partsPerCount': partsPerCount } },
    { returnDocument: 'after' },
  )
    .populate('customer')
    .populate('part');
  if (!updatedJob) return false;

  await AuditService.addJobAudit(oldJob, updatedJob, deviceId);
  emit('job', updatedJob);
  return true;
}

/**
 * Copies the parts a count routing ops used to keep onto their jobs' tasks that don't say one, as
 * the task now keeps it. Run at startup; returns how many tasks were given one.
 */
async function seedTaskPartsPerCount(): Promise<number> {
  // Read raw: the routing no longer has the field.
  const parts = await Part.collection
    .find<{ _id: Types.ObjectId; routing?: (RoutingOperation & { partsPerCount?: number })[] }>(
      { 'routing.partsPerCount': { $gt: 1 } },
      { projection: { routing: 1 } },
    )
    .toArray();
  let given = 0;
  for (const part of parts) {
    const routing = part.routing ?? [];
    const jobs = await Job.find({ part: part._id }, { productionTasks: 1 }).lean();
    for (const job of jobs) {
      for (const task of job.productionTasks ?? []) {
        if (task.partsPerCount || task.op == null) continue;
        const op =
          routing.find((candidate) => candidate.op === task.op) ??
          routing.find((candidate) => task.operation && candidate.operation === task.operation);
        const partsPerCount = normalizePartsPerCount(op?.partsPerCount);
        if (!partsPerCount || partsPerCount < 2) continue;
        await Job.updateOne(
          { _id: job._id, 'productionTasks.id': task.id },
          { $set: { 'productionTasks.$.partsPerCount': partsPerCount } },
        );
        given++;
      }
    }
  }
  return given;
}

/** Every job's part id, by job id. */
async function listPartIds(): Promise<Record<string, string>> {
  const jobs = await Job.find({}, { part: 1 }).lean();
  return Object.fromEntries(
    jobs.filter((job) => job.part).map((job) => [String(job._id), String(job.part)]),
  );
}

export default {
  list,
  listPartIds,
  listHistoryByPart,
  listMachineDashboard,
  findById,
  create,
  update,
  remove,
  lastPartsPerCount,
  setTaskPartsPerCount,
  seedTaskPartsPerCount,
};
