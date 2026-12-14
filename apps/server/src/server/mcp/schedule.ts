import type { McpServer } from '@modelcontextprotocol/server';
import { routingDepartmentLabel } from '@repo/utilities/parts';
import {
  addDays,
  diffDays,
  estimateScheduleLength,
  isDayKey,
  isSchedulableOperation,
  scheduleEnd,
} from '@repo/utilities/schedule';
import * as z from 'zod';
import Departments from '../../database/lib/department/department_service.js';
import Jobs from '../../database/lib/job/job_service.js';
import Machines from '../../database/lib/machine/machine_service.js';
import Parts from '../../database/lib/part/part_service.js';
import ScheduleService, {
  type ScheduleBookingDetail,
} from '../../database/lib/schedule/schedule_service.js';
import { getEntityIdOrNull } from '../../utilities/entities.js';
import { countWorkdays, findMachineOpenings, finishDay } from './schedule_openings.js';
import { jsonResult, PageInput, pageResult } from './utils.js';

/** How far find_bookings looks ahead when given no end and no job. */
const DEFAULT_RANGE_DAYS = 28;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const dayKey = z.string().refine(isDayKey, { message: 'Expected a YYYY-MM-DD date.' });

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const ScopeInput = {
  machineType: z
    .enum(['mill', 'lathe', 'swiss'])
    .optional()
    .describe(
      'Every machine of this type, across departments: mill is the whole milling side (DTs, 3 Axis, Robodrill...), as the schedule lets an op move between them.',
    ),
  department: z
    .string()
    .optional()
    .describe("One department's machines, by name or enough of it to match only one."),
  machine: z
    .string()
    .optional()
    .describe('One machine, by name or enough of it to match only one.'),
};

type Scope = { machineType?: MachineType; department?: string; machine?: string };

const oneScope = (input: Scope) =>
  [input.machineType, input.department, input.machine].filter((value) => value !== undefined)
    .length <= 1;
const oneScopeMessage = { message: 'Give at most one of machineType, department or machine.' };

const FindBookingsInput = z
  .object({
    ...ScopeInput,
    jobNumber: z.number().int().positive().optional().describe("Only this job's bookings."),
    from: dayKey
      .optional()
      .describe(
        'Bookings that run on or after this day, YYYY-MM-DD. Defaults to today, or to every booking when jobNumber is given.',
      ),
    to: dayKey
      .optional()
      .describe(
        `Bookings that start on or before this day, YYYY-MM-DD. Defaults to ${DEFAULT_RANGE_DAYS} days after from, or no end when jobNumber is given.`,
      ),
    ...PageInput,
  })
  .refine(oneScope, oneScopeMessage);

const FindOpeningsInput = z
  .object({
    ...ScopeInput,
    jobNumber: z
      .number()
      .int()
      .positive()
      .optional()
      .describe(
        "Find room for this job: each machine's opening must fit the op's estimated run time, and machines default to those the op can go on.",
      ),
    op: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("The job's routing op number (10, 20...); needed when it has several machine ops."),
    minWorkingDays: z
      .number()
      .int()
      .min(1)
      .max(260)
      .optional()
      .describe(
        "Only openings at least this many working days long. Default 1, or the op's estimate when jobNumber is given.",
      ),
    from: dayKey.optional().describe('Look from this day on, YYYY-MM-DD. Defaults to today.'),
    openingsPerMachine: z.number().int().min(1).max(10).default(3),
  })
  .refine(oneScope, oneScopeMessage)
  .refine((input) => input.op === undefined || input.jobNumber !== undefined, {
    message: 'op needs a jobNumber.',
  });

/** An exact name, or a part of one that only one candidate contains. */
function matchName<T>(
  items: T[],
  names: (item: T) => string[],
  wanted: string,
  label: string,
  hint = '',
) {
  const search = wanted.trim().toLowerCase();
  const exact = items.filter((item) => names(item).some((name) => name.toLowerCase() === search));
  if (exact.length) return exact;
  const partial = items.filter((item) =>
    names(item).some((name) => name.toLowerCase().includes(search)),
  );
  if (partial.length === 1) return partial;
  const all = [...new Set(items.map((item) => names(item)[0]))].join(', ');
  if (partial.length) {
    const several = [...new Set(partial.map((item) => names(item)[0]))].join(', ');
    throw new Error(`"${wanted}" matches several ${label}s: ${several}.`);
  }
  throw new Error(`No ${label} matches "${wanted}". The ${label}s are: ${all}.${hint}`);
}

function machineName(machine: MachineConfig) {
  return machine.displayName || machine.name;
}

function sortMachines(machines: MachineConfig[]) {
  return [...machines].sort(
    (left, right) =>
      collator.compare(left.department, right.department) ||
      collator.compare(machineName(left), machineName(right)),
  );
}

/** The machines a scope names; null when it names none, which means every machine. */
function scopeMachines(machines: MachineConfig[], scope: Scope): MachineConfig[] | null {
  if (scope.machineType) {
    const matched = machines.filter((machine) => machine.type === scope.machineType);
    if (!matched.length) throw new Error(`No machines of type ${scope.machineType}.`);
    return matched;
  }
  if (scope.department) {
    const departments = [
      ...new Set(machines.map((machine) => machine.department.trim()).filter(Boolean)),
    ];
    const [department] = matchName(
      departments,
      (name) => [name],
      scope.department,
      'department',
      ' For the whole milling side, use machineType mill instead.',
    );
    return machines.filter((machine) => machine.department.trim() === department);
  }
  if (scope.machine) {
    return matchName(
      machines,
      (machine) => [machineName(machine), machine.name],
      scope.machine,
      'machine',
    ).slice(0, 1);
  }
  return null;
}

/**
 * Machines an op in `department` can be booked on, by the schedule's rule: any machine of a type
 * that department's machines have, so a 3 Axis op fits every mill. An op in 'Other', with no
 * department, or in one no machine belongs to fits every machine.
 */
function machinesForDepartment(machines: MachineConfig[], department: string | null | undefined) {
  if (!department) return machines;
  const types = new Set(
    machines
      .filter((machine) => machine.departmentId === department)
      .map((machine) => machine.type),
  );
  return types.size ? machines.filter((machine) => types.has(machine.type)) : machines;
}

async function findJob(jobNumber: number): Promise<Job> {
  const job = (await Jobs.list({ jobNumber, limit: 1 })).items[0];
  if (!job) throw new Error(`No job ${jobNumber}.`);
  return job;
}

function dueDateOf(job: { dueDate?: Date | string | null }): string | null {
  // Due dates are saved at noon UTC, so the UTC date is the day that was picked.
  return job.dueDate ? new Date(job.dueDate).toISOString().slice(0, 10) : null;
}

interface BookingContext {
  machineById: Map<string, MachineConfig>;
  departmentNameById: Map<string, string>;
  settings: ScheduleSettings;
}

async function loadBookingContext(): Promise<BookingContext> {
  const [machines, departmentNameById, settings] = await Promise.all([
    Machines.list(),
    Departments.getNameById(),
    ScheduleService.getSettings(),
  ]);
  return {
    machineById: new Map(machines.map((machine) => [machine.id, machine])),
    departmentNameById,
    settings,
  };
}

/** A booking as the tools report it; the op's number and name are its current ones. */
function toBooking(entry: ScheduleBookingDetail, context: BookingContext) {
  const machine = context.machineById.get(entry.machineId);
  const routing = entry.job?.part?.routing ?? [];
  const operation = entry.routingId
    ? routing.find((candidate) => String(candidate._id) === entry.routingId)
    : undefined;
  const department = operation ? operation.department : (entry.department ?? null);
  const lastDay = addDays(entry.start, entry.days - 1);
  const dueDate = entry.job ? dueDateOf(entry.job) : null;

  return {
    id: entry._id.toString(),
    machine: machine ? machineName(machine) : entry.machineId,
    machineDepartment: machine?.department || null,
    wholeJob: entry.op == null && !entry.routingId,
    op: operation?.op ?? entry.op ?? null,
    operation: operation?.operation?.trim() || entry.operation || null,
    opDepartment: routingDepartmentLabel(department, context.departmentNameById) || null,
    start: entry.start,
    lastDay,
    days: entry.days,
    workingDays: countWorkdays(entry.start, scheduleEnd(entry), context.settings),
    finishesAfterDue: dueDate ? diffDays(dueDate, lastDay) > 0 : null,
  };
}

/** Every booking of a job, earliest first, for get_job. */
export async function listJobBookings(jobId: string) {
  const [entries, context] = await Promise.all([
    ScheduleService.findBookings({ jobId }),
    loadBookingContext(),
  ]);
  return entries
    .sort((left, right) => left.start.localeCompare(right.start))
    .map((entry) => toBooking(entry, context));
}

/** The op a job is to be booked for: the one asked for, or its only machine op. */
function pickOperation(job: Job, routing: RoutingOperation[], op: number | undefined) {
  const machineOps = routing.filter(isSchedulableOperation);
  if (op !== undefined) {
    const operation = routing.find((candidate) => candidate.op === op);
    if (!operation) {
      const ops = routing.map((candidate) => candidate.op).join(', ') || 'none';
      throw new Error(`Job ${job.jobNumber} has no op ${op}; its ops are ${ops}.`);
    }
    if (!isSchedulableOperation(operation)) {
      throw new Error(`Op ${op} of job ${job.jobNumber} is not a machine op, so it isn't booked.`);
    }
    return operation;
  }
  if (machineOps.length > 1) {
    const ops = machineOps
      .map((candidate) => `${candidate.op} ${candidate.operation}`.trim())
      .join(', ');
    throw new Error(`Job ${job.jobNumber} has several machine ops (${ops}); pass op.`);
  }
  // No machine ops: the job is booked whole, with no estimate to go on.
  return machineOps[0] ?? null;
}

export default function registerScheduleTools(server: McpServer): void {
  server.registerTool(
    'find_bookings',
    {
      title: 'Find schedule bookings',
      description:
        "What is booked on the machine schedule: each booking puts one routing op of a job (or a whole job) on a machine for a run of days. Filter by machine, department or machine type, by job, and by date range. Each result gives the job, the op with its current number and name, the machine, start and lastDay (inclusive), calendar days and working days, and whether it ends after the job's due date.",
      inputSchema: FindBookingsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ jobNumber, from, to, limit, offset, ...scope }) => {
      const context = await loadBookingContext();
      const machines = scopeMachines([...context.machineById.values()], scope);
      const job = jobNumber ? await findJob(jobNumber) : null;

      const start = from ?? (job ? undefined : ScheduleService.shopToday());
      const end = to ?? (job || !start ? undefined : addDays(start, DEFAULT_RANGE_DAYS - 1));
      if (start && end && diffDays(start, end) < 0) throw new Error('from must be before to.');

      const entries = await ScheduleService.findBookings({
        from: start,
        to: end ? addDays(end, 1) : undefined,
        machineIds: machines?.map((machine) => machine.id),
        jobId: job?._id.toString(),
      });
      const items = entries
        .map((entry) => ({ entry, booking: toBooking(entry, context) }))
        .sort(
          (left, right) =>
            (job ? left.entry.start.localeCompare(right.entry.start) : 0) ||
            collator.compare(left.booking.machine, right.booking.machine) ||
            left.entry.start.localeCompare(right.entry.start),
        );

      return pageResult(
        'bookings',
        { items: items.slice(offset, offset + limit), total: items.length, offset },
        ({ entry, booking }) => {
          const bookedJob = entry.job;
          return {
            ...booking,
            job: bookedJob && {
              id: bookedJob._id.toString(),
              jobNumber: bookedJob.jobNumber,
              status: bookedJob.status,
              priority: bookedJob.priority ?? 'normal',
              customer: bookedJob.customerName || null,
              partId: bookedJob.part?._id.toString() ?? null,
              partNumber: bookedJob.partNumber || null,
              partDescription: bookedJob.partDescription || null,
              qty: bookedJob.qty,
              dueDate: dueDateOf(bookedJob),
            },
          };
        },
        { from: start ?? null, to: end ?? null },
      );
    },
  );

  server.registerTool(
    'find_schedule_openings',
    {
      title: 'Find schedule openings',
      description:
        "When machines are next free on the schedule. For each machine: its free stretches from a day on (gaps between bookings of at least minWorkingDays working days, then the open-ended time after its last booking), earliest first, and freeFrom, the day after its last booking. Machines come sorted by their first opening, so the first is the soonest. With jobNumber (and op), each machine's openings must fit the op's estimated run time on that machine (qty x cycle time over the department's working hours and utilization) and give the day it would finish. runningWithoutBooking lists jobs running on a machine now that aren't booked on it today: the schedule may not show the machine's real load.",
      inputSchema: FindOpeningsInput,
      annotations: { readOnlyHint: true },
    },
    async ({ jobNumber, op, minWorkingDays, from, openingsPerMachine, ...scope }) => {
      const context = await loadBookingContext();
      const { settings } = context;
      const today = ScheduleService.shopToday();
      const start = from ?? today;
      const allMachines = [...context.machineById.values()];

      const job = jobNumber ? await findJob(jobNumber) : null;
      const partId = job ? getEntityIdOrNull(job.part) : null;
      const part = partId ? await Parts.findById(partId) : null;
      const operation = job ? pickOperation(job, part?.routing ?? [], op) : null;
      const cycleMinutes = operation && Number(operation.time) > 0 ? Number(operation.time) : null;

      const machines = sortMachines(
        scopeMachines(allMachines, scope) ??
          (operation ? machinesForDepartment(allMachines, operation.department) : allMachines),
      );

      const [entries, running] = await Promise.all([
        ScheduleService.findBookings({
          from: diffDays(today, start) < 0 ? start : today,
          machineIds: machines.map((machine) => machine.id),
        }),
        ScheduleService.runningJobNumbers(),
      ]);

      const results = machines.map((machine) => {
        const bookings = entries.filter((entry) => entry.machineId === machine.id);
        const estimate =
          job && cycleMinutes
            ? estimateScheduleLength({
                cycleMinutes,
                qty: job.qty,
                departmentId: machine.departmentId,
                start,
                settings,
              })
            : null;
        const needed = minWorkingDays ?? estimate?.workingDays ?? 1;
        const { openings, freeFrom } = findMachineOpenings(bookings, start, settings, needed);

        const bookedToday = new Set(
          bookings
            .filter((entry) => entry.start <= today && today < scheduleEnd(entry))
            .map((entry) => entry.job?.jobNumber),
        );
        const runningNow = running.get(machine.id) ?? [];
        const dueDate = job ? dueDateOf(job) : null;

        return {
          machine: machineName(machine),
          department: machine.department || null,
          type: machine.type,
          workingDaysNeeded: needed,
          freeFrom,
          runningNow,
          runningWithoutBooking: runningNow.filter((number) => !bookedToday.has(number)),
          openings: openings.slice(0, openingsPerMachine).map((opening) => {
            if (!job) return opening;
            const finishes = finishDay(opening.start, needed, settings);
            return {
              ...opening,
              wouldFinish: finishes,
              lateForDue: dueDate ? diffDays(dueDate, finishes) > 0 : null,
            };
          }),
        };
      });

      results.sort(
        (left, right) =>
          (left.openings[0]?.start ?? '').localeCompare(right.openings[0]?.start ?? '') ||
          collator.compare(left.machine, right.machine),
      );

      return jsonResult({
        from: start,
        workdays: settings.workdays.length
          ? settings.workdays.map((day) => WEEKDAYS[day])
          : WEEKDAYS,
        job: job && {
          jobNumber: job.jobNumber,
          qty: job.qty,
          dueDate: dueDateOf(job),
          op: operation?.op ?? null,
          operation: operation?.operation?.trim() || null,
          opDepartment:
            routingDepartmentLabel(operation?.department, context.departmentNameById) || null,
          cycleMinutes,
          note: cycleMinutes
            ? null
            : 'No cycle time to estimate from, so openings are only held to minWorkingDays.',
        },
        machines: results,
      });
    },
  );
}
