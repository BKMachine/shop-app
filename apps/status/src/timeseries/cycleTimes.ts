import JobService from '../database/lib/job/job_service.js';
import machines from '../machines/index.js';
import { queryRows } from './influx.js';
import { buildPartsRanChangesQuery, countedParts } from './partsRan.js';
import { type CountedParts, CYCLE_TOLERANCE, fitCycle, type TaskSpan } from './partsValue.js';

/**
 * The machine time each routing op has taken a count lately, from the counts machines made while
 * its task was open, set beside the routing. The main server turns the ones that don't fit into
 * suggestions to review.
 *
 * Only stretches where it is plain which op ran are taken: the op was the only task open on the
 * machine, or its routing fit the machine time and the other open ops' didn't.
 */

export const MAX_CYCLE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How a routing op's minutes compare with what the machines took. */
export type CycleTimeFit = 'fits' | 'mismatch' | 'missing';

/** A job's task whose counts an op's machine time was taken from. */
export interface CycleTimeTask {
  job: number;
  /** The task's id within its job. */
  taskId: string;
  machine: string;
  /** Parts each count stood for on the task. */
  partsPerCount: number;
  counts: number;
}

export interface OpCycleTimes {
  partId: string;
  part: string;
  routingId: string;
  op: number | null;
  operation: string;
  /** The routing's minutes a part, or null when it has none. */
  minutes: number | null;
  /**
   * Parts a cycle of the tasks with the most counts. The times a count below are at it: each
   * count is taken a part at a time, by its own task's parts a cycle, so tasks set to different
   * ones compare.
   */
  partsPerCount: number;
  fit: CycleTimeFit;
  /** Counts with a known machine time, which the times are taken from. */
  counts: number;
  /** The middle machine time a count, in minutes, and the quarters either side of it. */
  minutesPerCount: number;
  low: number;
  high: number;
  machines: string[];
  jobs: number[];
  /** When the first and last of the counts ran, as ISO times. */
  firstAt: string;
  lastAt: string;
  tasks: CycleTimeTask[];
}

/** The range asked for can't be used, which is the caller's mistake rather than a failure. */
export class InvalidCycleDaysError extends Error {}

interface Sample {
  minutes: number;
  weight: number;
}

/** The value a share of the weight lies below, from samples sorted by value. */
function weightedQuantile(sorted: Sample[], share: number): number {
  const total = sorted.reduce((sum, sample) => sum + sample.weight, 0);
  let seen = 0;
  for (const sample of sorted) {
    seen += sample.weight;
    if (seen >= share * total) return sample.minutes;
  }
  return sorted.at(-1)?.minutes ?? 0;
}

/** The parts a cycle most of the counts were made at; the smaller one when two tie. */
function mostCountedPartsPerCount(tasks: CycleTimeTask[]): number {
  const counts = new Map<number, number>();
  for (const task of tasks) {
    counts.set(task.partsPerCount, (counts.get(task.partsPerCount) ?? 0) + task.counts);
  }
  let best = 1;
  let bestCounts = -1;
  for (const [parts, total] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
    if (total > bestCounts) {
      best = parts;
      bestCounts = total;
    }
  }
  return best;
}

/** The single open op a stretch's counts plainly belong to, if there is one. */
function plainOp(open: TaskSpan[], machineMinutes: number): TaskSpan | undefined {
  if (open.length === 1) return open[0];
  const fit = fitCycle(open, machineMinutes);
  return fit.spans.length === 1 && !fit.mismatched ? fit.spans[0] : undefined;
}

/** Puts each stretch's machine time with the op that ran it, and sums them up by op. */
export function summarizeCycleTimes(
  counted: CountedParts[],
  spans: TaskSpan[],
  machineName: (id: string) => string,
): OpCycleTimes[] {
  const byMachine = new Map<string, TaskSpan[]>();
  for (const span of spans) {
    const list = byMachine.get(span.machineId) ?? [];
    list.push(span);
    byMachine.set(span.machineId, list);
  }

  const byOp = new Map<
    string,
    {
      span: TaskSpan;
      samples: Sample[];
      machines: Set<string>;
      jobs: Set<number>;
      at: number[];
      tasks: Map<string, CycleTimeTask>;
    }
  >();
  for (const entry of counted) {
    if (!(entry.timed > 0) || !(entry.timedMs > 0)) continue;
    const machineMinutes = entry.timedMs / entry.timed / 60000;
    const open = (byMachine.get(entry.machineId) ?? []).filter(
      (span) => span.from <= entry.at && entry.at < span.to,
    );
    const span = plainOp(open, machineMinutes);
    if (!span?.routingId || !span.partId || span.noCycleTime) continue;

    const key = `${span.partId} ${span.routingId}`;
    let op = byOp.get(key);
    if (!op) {
      op = { span, samples: [], machines: new Set(), jobs: new Set(), at: [], tasks: new Map() };
      byOp.set(key, op);
    }
    // A part at a time, by the parts a cycle the count's own task was set to.
    op.samples.push({ minutes: machineMinutes / span.partsPerCount, weight: entry.timed });
    const machine = machineName(entry.machineId);
    op.machines.add(machine);
    op.jobs.add(span.job);
    op.at.push(entry.at);
    const taskKey = `${span.job} ${span.taskId}`;
    const task = op.tasks.get(taskKey) ?? {
      job: span.job,
      taskId: span.taskId,
      machine,
      partsPerCount: span.partsPerCount,
      counts: 0,
    };
    task.counts += entry.timed;
    op.tasks.set(taskKey, task);
  }

  return [...byOp.values()].map(({ span, samples, machines: names, jobs, at, tasks }) => {
    const taskList = [...tasks.values()].sort(
      (a, b) => a.job - b.job || a.machine.localeCompare(b.machine),
    );
    const partsPerCount = mostCountedPartsPerCount(taskList);
    const sorted = [...samples].sort((a, b) => a.minutes - b.minutes);
    const perPart = weightedQuantile(sorted, 0.5);
    const fit: CycleTimeFit =
      span.minutes === null
        ? 'missing'
        : Math.abs(perPart - span.minutes) / span.minutes <= CYCLE_TOLERANCE + 1e-9
          ? 'fits'
          : 'mismatch';
    return {
      partId: span.partId,
      part: span.part,
      routingId: span.routingId as string,
      op: span.op,
      operation: span.operation,
      minutes: span.minutes,
      partsPerCount,
      fit,
      counts: samples.reduce((sum, sample) => sum + sample.weight, 0),
      minutesPerCount: perPart * partsPerCount,
      low: weightedQuantile(sorted, 0.25) * partsPerCount,
      high: weightedQuantile(sorted, 0.75) * partsPerCount,
      machines: [...names].sort(),
      jobs: [...jobs].sort((a, b) => a - b),
      firstAt: new Date(Math.min(...at)).toISOString(),
      lastAt: new Date(Math.max(...at)).toISOString(),
      tasks: taskList,
    };
  });
}

/** The machine time each routing op has taken a count over the last `days` days. */
export async function getCycleTimes(days: number, now = new Date()): Promise<OpCycleTimes[]> {
  if (!Number.isInteger(days) || days < 1 || days > MAX_CYCLE_DAYS) {
    throw new InvalidCycleDaysError(`Days are a whole number from 1 to ${MAX_CYCLE_DAYS}`);
  }
  const start = new Date(now.valueOf() - days * DAY_MS);
  const [changes, spans] = await Promise.all([
    queryRows(buildPartsRanChangesQuery(start, now)),
    JobService.taskSpansBetween(start, now),
  ]);
  return summarizeCycleTimes(
    countedParts(changes),
    spans,
    (id) => machines.get(id)?.doc.name ?? id,
  );
}
