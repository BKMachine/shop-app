import type { McpServer } from '@modelcontextprotocol/server';
import { DEFAULT_BUSINESS_TIME_ZONE } from '@repo/utilities/time';
import { DateTime } from 'luxon';
import * as z from 'zod';
import Machines from '../../database/lib/machine/machine_service.js';
import { getCycleTimes, getStatusApi } from '../../services/status_api_client.js';
import mongoObjectId from '../../utilities/mongoObjectId.js';
import { type PartsRanRow, summarizePartsRan } from './parts_ran_summary.js';
import { machineName, oneScope, oneScopeMessage, ScopeInput, scopeMachines } from './schedule.js';
import { dayKey, jsonResult, PageInput } from './utils.js';

/** The longest range the status app counts parts over, in days. */
const MAX_PARTS_RAN_DAYS = 366;
/**
 * The most days utilization is read for. The status app takes a few seconds a day and gives up on
 * a query after 10 seconds, so it is asked one day at a time.
 */
const MAX_UTILIZATION_DAYS = 7;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function shopToday(): string {
  return DateTime.now().setZone(DEFAULT_BUSINESS_TIME_ZONE).toISODate() ?? '';
}

function daysBetween(from: string, to: string): number {
  return Math.round(DateTime.fromISO(to).diff(DateTime.fromISO(from), 'days').days) + 1;
}

const PartsRanInput = z
  .object({
    from: dayKey
      .optional()
      .describe('First shop day, YYYY-MM-DD. Defaults to `to`, or today when neither is given.'),
    to: dayKey.optional().describe('Last shop day, YYYY-MM-DD, included. Defaults to today.'),
    ...ScopeInput,
    jobNumber: z
      .number()
      .int()
      .positive()
      .optional()
      .describe("Only this job's parts, on whichever machines ran them."),
    groupBy: z
      .enum(['machine', 'department', 'day', 'job'])
      .default('machine')
      .describe(
        'machine: each machine with its days running, average a day and best day; department: each department; day: each day, oldest first; job: each op of each job, with its routing minutes and the value of one part.',
      ),
    limit: z.number().int().min(1).max(400).default(100),
    offset: z.number().int().min(0).default(0),
  })
  .refine(oneScope, oneScopeMessage);

const CycleTimesInput = z.object({
  partId: mongoObjectId.optional().describe("Only this part's ops (id from find_parts)."),
  jobNumber: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Only the ops this job ran, and its tasks still running.'),
  days: z
    .number()
    .int()
    .min(1)
    .max(60)
    .default(30)
    .describe('How many days back the machine counts are read from, up to 60.'),
  fit: z
    .enum(['fits', 'mismatch', 'missing'])
    .optional()
    .describe(
      'Only ops whose routing minutes compare to the machine time this way: fits (within 20%), mismatch (off by more), or missing (the routing has no minutes).',
    ),
  ...PageInput,
});

const UtilizationInput = z.object({
  from: dayKey
    .optional()
    .describe('First shop day, YYYY-MM-DD. Defaults to `to`, or today when neither is given.'),
  to: dayKey.optional().describe('Last shop day, YYYY-MM-DD, included. Defaults to today.'),
});

interface DepartmentUtilization {
  department: string;
  greenPercent: number;
}

/** One shop day's utilization, up to now for today; an error stays with its day. */
async function readUtilizationDay(day: string, now: DateTime) {
  const start = DateTime.fromISO(day, { zone: DEFAULT_BUSINESS_TIME_ZONE }).startOf('day');
  const end = DateTime.min(start.endOf('day'), now);
  try {
    const body = await getStatusApi<{ performance?: DepartmentUtilization[] }>(
      'stats/department-performance',
      { from: start.toUTC().toISO() ?? '', to: end.toUTC().toISO() ?? '' },
    );
    return { day, departments: body.performance ?? [] };
  } catch (error) {
    return { day, error: error instanceof Error ? error.message : String(error) };
  }
}

const perPart = (minutesPerCount: number, partsPerCount: number) =>
  Math.round((minutesPerCount / Math.max(1, partsPerCount)) * 100) / 100;

function toOpCycleTime(op: OpCycleTimes) {
  return {
    partId: op.partId,
    part: op.part,
    op: op.op,
    operation: op.operation,
    fit: op.fit,
    routingMinutesPerPart: op.minutes === null ? null : perPart(op.minutes, 1),
    measuredMinutesPerPart: perPart(op.minutesPerCount, op.partsPerCount),
    lowMinutesPerPart: perPart(op.low, op.partsPerCount),
    highMinutesPerPart: perPart(op.high, op.partsPerCount),
    partsPerCycle: op.partsPerCount,
    counts: op.counts,
    leftOutCounts: op.leftOut ?? 0,
    machines: op.machines,
    jobs: op.jobs,
    firstAt: op.firstAt,
    lastAt: op.lastAt,
  };
}

function toRunningCycleTime(task: RunningTaskCycleTimes) {
  return {
    jobNumber: task.job,
    machine: task.machine,
    partId: task.partId,
    part: task.part,
    op: task.op,
    operation: task.operation,
    fit: task.fit,
    routingMinutesPerPart: task.minutes === null ? null : perPart(task.minutes, 1),
    measuredMinutesPerPart: perPart(task.minutesPerCount, task.partsPerCount),
    lowMinutesPerPart: perPart(task.low, task.partsPerCount),
    highMinutesPerPart: perPart(task.high, task.partsPerCount),
    partsPerCycle: task.partsPerCount,
    counts: task.counts,
    firstAt: task.firstAt,
    lastAt: task.lastAt,
    timeChange: task.jump
      ? {
          at: task.jump.at,
          minutesPerPartBefore: perPart(task.jump.before, task.partsPerCount),
          minutesPerPartAfter: perPart(task.jump.after, task.partsPerCount),
        }
      : null,
  };
}

export default function registerProductionTools(server: McpServer): void {
  server.registerTool(
    'get_parts_ran',
    {
      title: 'Get parts ran',
      description:
        "The production report: the parts the machines counted over a range of shop days and what they were worth, from the machines' part counters (the Parts Ran report). value is dollars: each part is worth its shop rate ($/hour after material) for its op's routing minutes, so a part's ops add up to its price less material, and it is credited to the job task open on the machine when it was counted. unmatchedParts were counted with no task open, so have no value. mismatchedParts had a machine time that fit none of the open ops and were valued at the closest. A count on a machine with two tasks open goes to both (sharedCounts). valuePerPart is over the valued parts. totals covers everything matched, not only this page. Days are shop days; today is still counting.",
      inputSchema: PartsRanInput,
      annotations: { readOnlyHint: true },
    },
    async ({ from, to, machineType, department, machine, jobNumber, groupBy, limit, offset }) => {
      const last = to ?? from ?? shopToday();
      const first = from ?? last;
      if (first > last) throw new Error('from must not be after to.');
      if (daysBetween(first, last) > MAX_PARTS_RAN_DAYS) {
        throw new Error(`The range can be ${MAX_PARTS_RAN_DAYS} days at most.`);
      }

      const [machines, body] = await Promise.all([
        Machines.list(),
        getStatusApi<{ parts?: PartsRanRow[] }>('stats/parts-ran', { from: first, to: last }),
      ]);
      const scoped = scopeMachines(machines, { machineType, department, machine });
      const scopedIds = scoped ? new Set(scoped.map((item) => item.id)) : null;
      const rows = (body.parts ?? []).filter((row) => !scopedIds || scopedIds.has(row.id));

      const summary = summarizePartsRan(rows, {
        groupBy,
        jobNumber,
        machines: new Map(
          machines.map((item) => [
            item.id,
            { name: machineName(item), department: item.department },
          ]),
        ),
      });
      const page = summary.rows.slice(offset, offset + limit);
      const nextOffset = offset + page.length;
      return jsonResult({
        from: first,
        to: last,
        groupBy,
        totals: summary.totals,
        total: summary.rows.length,
        nextOffset: nextOffset < summary.rows.length ? nextOffset : null,
        rows: page,
      });
    },
  );

  server.registerTool(
    'get_measured_cycle_times',
    {
      title: 'Get measured cycle times',
      description:
        "How long routing ops really take on the machines, from their part counters over the last days, beside the routing's minutes a part (what quotes and the schedule use). ops are summed from job tasks that have ended; running lists tasks still open, each on its own. measuredMinutesPerPart is the middle machine time a part, with lowMinutesPerPart and highMinutesPerPart the quarters either side; partsPerCycle is the setup's parts a count (a 2-up fixture is 2). fit: fits (within 20% of the routing), mismatch, or missing (no routing minutes). The Review page raises the ones that don't fit for someone to fix. Only ops whose tasks ran in the range appear; leftOutCounts were set aside as another job's, counted on a task left open. timeChange on a running task is where its time changed for good partway, often the next job run on a task never ended.",
      inputSchema: CycleTimesInput,
      annotations: { readOnlyHint: true },
    },
    async ({ partId, jobNumber, days, fit, limit, offset }) => {
      const { ops, running } = await getCycleTimes(days);
      const matches = (item: { partId: string; fit: CycleTimeFit }) =>
        (!partId || item.partId === partId) && (!fit || item.fit === fit);
      const matchedOps = ops
        .filter((op) => matches(op) && (jobNumber === undefined || op.jobs.includes(jobNumber)))
        .sort(
          (left, right) =>
            collator.compare(left.part, right.part) || (left.op ?? 0) - (right.op ?? 0),
        );
      const matchedRunning = running.filter(
        (task) => matches(task) && (jobNumber === undefined || task.job === jobNumber),
      );
      const page = matchedOps.slice(offset, offset + limit);
      const nextOffset = offset + page.length;

      return jsonResult({
        days,
        total: matchedOps.length,
        nextOffset: nextOffset < matchedOps.length ? nextOffset : null,
        ops: page.map(toOpCycleTime),
        running: matchedRunning.map(toRunningCycleTime),
      });
    },
  );

  server.registerTool(
    'get_department_utilization',
    {
      title: 'Get department utilization',
      description: `How busy each department's machines were, by shop day: greenPercent is the share of a machine's online time it spent running (green on the Status board), averaged over the department's machines. Time a machine was offline doesn't count, so a day with none online (a weekend) has no departments. Up to ${MAX_UTILIZATION_DAYS} days, read a day at a time (a few seconds each); today runs to now. averageGreenPercent weighs each day a department has a figure for the same, however long its machines were online.`,
      inputSchema: UtilizationInput,
      annotations: { readOnlyHint: true },
    },
    async ({ from, to }) => {
      const last = to ?? from ?? shopToday();
      const first = from ?? last;
      if (first > last) throw new Error('from must not be after to.');
      if (daysBetween(first, last) > MAX_UTILIZATION_DAYS) {
        throw new Error(`The range can be ${MAX_UTILIZATION_DAYS} days at most.`);
      }

      const now = DateTime.now().setZone(DEFAULT_BUSINESS_TIME_ZONE);
      const days = [];
      // One at a time, as the status app's queries are slow and share its database.
      for (let day = first; day <= last && day <= (now.toISODate() ?? day); ) {
        days.push(await readUtilizationDay(day, now));
        day = DateTime.fromISO(day).plus({ days: 1 }).toISODate() ?? last;
      }

      const byDepartment = new Map<string, number[]>();
      for (const entry of days) {
        for (const { department, greenPercent } of entry.departments ?? []) {
          byDepartment.set(department, [...(byDepartment.get(department) ?? []), greenPercent]);
        }
      }
      return jsonResult({
        from: first,
        to: last,
        departments: [...byDepartment.entries()]
          .sort(([left], [right]) => collator.compare(left, right))
          .map(([department, percents]) => ({
            department,
            averageGreenPercent:
              Math.round(
                (percents.reduce((sum, value) => sum + value, 0) / percents.length) * 100,
              ) / 100,
            days: percents.length,
          })),
        days,
      });
    },
  );
}
