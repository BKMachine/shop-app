import JobService from '../database/lib/job/job_service.js';
import machines from '../machines/index.js';
import { queryRows } from './influx.js';
import { buildPartsRanChangesQuery, countedParts } from './partsRan.js';
import {
  type CountedParts,
  CYCLE_TOLERANCE,
  fitCycle,
  minutesPerCount,
  type TaskSpan,
} from './partsValue.js';

/**
 * The machine time each routing op has taken a count lately, from the counts machines made while
 * its task was open, set beside the routing. The main server turns the ones that don't fit into
 * suggestions to review.
 *
 * Only tasks that have ended are summed by op: by then the operator has had the chance to end and
 * start tasks at a changeover. Tasks still running are given one at a time, for the main server to
 * warn about while they can still be put right.
 *
 * Only stretches where it is plain which op ran are taken: the op was the only task open on the
 * machine, or its routing fit the machine time and the other open ops' didn't. And where a task's
 * time changed for good partway (a jump), as when the next job ran before the task was ended, only
 * the side that is the op's own is summed for it.
 */

export const MAX_CYCLE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Counts each side of a jump needs, so a few odd cycles aren't taken for one. */
export const MIN_JUMP_COUNTS = 5;
/** How far apart the times either side of a jump are at least, as a share of the smaller. */
export const JUMP_CHANGE = 0.3;
/** Each side's middle half within this factor of each other, so each side is a steady run. */
const JUMP_SPREAD = 1.25;
/** At most this many cuts are weighed to find a jump, which is then placed exactly. */
const JUMP_CANDIDATES = 120;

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

/** Where a task's machine time a count changed for good, partway through it. */
export interface CycleTimeJump {
  /** When the first count after the change ran, as an ISO time. */
  at: string;
  /** The middle machine time a count before and after it, in minutes. */
  before: number;
  after: number;
  countsBefore: number;
  countsAfter: number;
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
  /** Counts left out for being the other side of a jump in their task's time. */
  leftOut: number;
}

/** A task still running and its machine time so far, for the main server to warn about. */
export interface RunningTaskCycleTimes {
  job: number;
  taskId: string;
  machine: string;
  partId: string;
  part: string;
  routingId: string;
  op: number | null;
  operation: string;
  /** The routing's minutes a part, or null when it has none. */
  minutes: number | null;
  /** Parts each count stands for on the task; the times a count below are at it. */
  partsPerCount: number;
  fit: CycleTimeFit;
  counts: number;
  minutesPerCount: number;
  low: number;
  high: number;
  firstAt: string;
  lastAt: string;
  /** Where its time changed for good, which is often the next job running on an open task. */
  jump: CycleTimeJump | null;
}

export interface CycleTimes {
  /** Ops summed from the tasks that have ended. */
  ops: OpCycleTimes[];
  /** The tasks still running, one each. */
  running: RunningTaskCycleTimes[];
}

/** The range asked for can't be used, which is the caller's mistake rather than a failure. */
export class InvalidCycleDaysError extends Error {}

interface Sample {
  minutes: number;
  weight: number;
}

/** A stretch's counts on a task: when they ran and their machine time a count. */
interface TaskSample extends Sample {
  at: number;
}

interface Spread {
  low: number;
  middle: number;
  high: number;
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

/** The middle of samples' times, weighted by their counts, and the quarters either side of it. */
function spread(samples: Sample[]): Spread {
  const sorted = [...samples].sort((a, b) => a.minutes - b.minutes);
  return {
    low: weightedQuantile(sorted, 0.25),
    middle: weightedQuantile(sorted, 0.5),
    high: weightedQuantile(sorted, 0.75),
    weight: samples.reduce((sum, sample) => sum + sample.weight, 0),
  };
}

function isSteady(side: Spread): boolean {
  return side.low > 0 && side.high / side.low <= JUMP_SPREAD;
}

function changeBetween(a: number, b: number): number {
  return Math.max(a, b) / Math.min(a, b) - 1;
}

/** The cut, between `from` and `to`, where the fewest counts sit nearer the other side's time. */
function closestCut(samples: TaskSample[], before: number, after: number): number {
  const total = samples.reduce((sum, sample) => sum + sample.weight, 0);
  const nearAfter = samples.map(
    (sample) =>
      Math.abs(Math.log(sample.minutes / after)) < Math.abs(Math.log(sample.minutes / before)),
  );
  // Misplaced with the cut before the first sample: every count nearer the time before.
  let misplaced = samples.reduce((sum, sample, at) => sum + (nearAfter[at] ? 0 : sample.weight), 0);
  let seen = 0;
  let best = { index: -1, misplaced: Number.POSITIVE_INFINITY };
  for (let index = 1; index < samples.length; index++) {
    const sample = samples[index - 1] as TaskSample;
    seen += sample.weight;
    misplaced += nearAfter[index - 1] ? sample.weight : -sample.weight;
    if (seen < MIN_JUMP_COUNTS || total - seen < MIN_JUMP_COUNTS) continue;
    if (misplaced < best.misplaced) best = { index, misplaced };
  }
  return best.index;
}

/**
 * Where a task's machine time a count changed for good, if it did, with the index of the first
 * sample after it. Of the cuts leaving a steady run of `MIN_JUMP_COUNTS` counts or more on either
 * side, with middles at least `JUMP_CHANGE` apart, the one furthest apart is taken, then placed
 * where the fewest counts sit on the wrong side of it. Samples are in time order.
 */
export function findJump(samples: TaskSample[]): { index: number; jump: CycleTimeJump } | null {
  const total = samples.reduce((sum, sample) => sum + sample.weight, 0);
  if (samples.length < 2 || total < 2 * MIN_JUMP_COUNTS) return null;

  const before: number[] = [0];
  for (const sample of samples) before.push((before.at(-1) ?? 0) + sample.weight);
  const step = Math.max(1, Math.floor((samples.length - 1) / JUMP_CANDIDATES));
  let best: { index: number; change: number; before: Spread; after: Spread } | null = null;
  for (let index = 1; index < samples.length; index += step) {
    const weight = before[index] ?? 0;
    if (weight < MIN_JUMP_COUNTS || total - weight < MIN_JUMP_COUNTS) continue;
    const sides = { before: spread(samples.slice(0, index)), after: spread(samples.slice(index)) };
    if (!isSteady(sides.before) || !isSteady(sides.after)) continue;
    const change = changeBetween(sides.before.middle, sides.after.middle);
    if (change < JUMP_CHANGE) continue;
    if (!best || change > best.change + 1e-9) best = { index, change, ...sides };
  }
  if (!best) return null;

  let index = closestCut(samples, best.before.middle, best.after.middle);
  let sides =
    index > 0
      ? { before: spread(samples.slice(0, index)), after: spread(samples.slice(index)) }
      : null;
  if (!sides || changeBetween(sides.before.middle, sides.after.middle) < JUMP_CHANGE) {
    index = best.index;
    sides = { before: best.before, after: best.after };
  }
  return {
    index,
    jump: {
      at: new Date((samples[index] as TaskSample).at).toISOString(),
      before: sides.before.middle,
      after: sides.after.middle,
      countsBefore: sides.before.weight,
      countsAfter: sides.after.weight,
    },
  };
}

/**
 * Which side of a jump in an ended task is the op's own: the one that fits the routing when only
 * one does, else the one with more counts. The other is another job's, counted on the task
 * because it was ended late or started early.
 */
function ownSide(jump: CycleTimeJump, routing: number | null): 'before' | 'after' {
  const fits = (minutes: number) =>
    routing !== null && Math.abs(minutes - routing) / routing <= CYCLE_TOLERANCE + 1e-9;
  if (fits(jump.before) !== fits(jump.after)) return fits(jump.before) ? 'before' : 'after';
  return jump.countsAfter > jump.countsBefore ? 'after' : 'before';
}

function fitOf(minutes: number, routing: number | null): CycleTimeFit {
  if (routing === null) return 'missing';
  return Math.abs(minutes - routing) / routing <= CYCLE_TOLERANCE + 1e-9 ? 'fits' : 'mismatch';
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

function runningTask(
  span: TaskSpan,
  samples: TaskSample[],
  jump: CycleTimeJump | null,
  machine: string,
): RunningTaskCycleTimes {
  const times = spread(samples);
  return {
    job: span.job,
    taskId: span.taskId,
    machine,
    partId: span.partId,
    part: span.part,
    routingId: span.routingId as string,
    op: span.op,
    operation: span.operation,
    minutes: span.minutes,
    partsPerCount: span.partsPerCount,
    fit: fitOf(times.middle, minutesPerCount(span)),
    counts: times.weight,
    minutesPerCount: times.middle,
    low: times.low,
    high: times.high,
    firstAt: new Date((samples[0] as TaskSample).at).toISOString(),
    lastAt: new Date((samples.at(-1) as TaskSample).at).toISOString(),
    jump,
  };
}

/**
 * Puts each stretch's machine time with the task that ran it. Ended tasks are summed up by op,
 * less the far side of any jump; running ones are given one at a time.
 */
export function summarizeCycleTimes(
  counted: CountedParts[],
  spans: TaskSpan[],
  machineName: (id: string) => string,
): CycleTimes {
  const byMachine = new Map<string, TaskSpan[]>();
  for (const span of spans) {
    const list = byMachine.get(span.machineId) ?? [];
    list.push(span);
    byMachine.set(span.machineId, list);
  }

  const byTask = new Map<string, { span: TaskSpan; samples: TaskSample[] }>();
  for (const entry of [...counted].sort((a, b) => a.at - b.at)) {
    if (!(entry.timed > 0) || !(entry.timedMs > 0)) continue;
    const machineMinutes = entry.timedMs / entry.timed / 60000;
    const open = (byMachine.get(entry.machineId) ?? []).filter(
      (span) => span.from <= entry.at && entry.at < span.to,
    );
    const span = plainOp(open, machineMinutes);
    if (!span?.routingId || !span.partId || span.noCycleTime) continue;

    const key = `${span.job} ${span.taskId}`;
    let task = byTask.get(key);
    if (!task) {
      task = { span, samples: [] };
      byTask.set(key, task);
    }
    task.samples.push({ at: entry.at, minutes: machineMinutes, weight: entry.timed });
  }

  const running: RunningTaskCycleTimes[] = [];
  const byOp = new Map<
    string,
    {
      span: TaskSpan;
      samples: Sample[];
      machines: Set<string>;
      jobs: Set<number>;
      at: number[];
      tasks: CycleTimeTask[];
      leftOut: number;
    }
  >();
  for (const { span, samples } of byTask.values()) {
    const machine = machineName(span.machineId);
    const found = findJump(samples);
    if (span.running) {
      running.push(runningTask(span, samples, found?.jump ?? null, machine));
      continue;
    }

    let kept = samples;
    let leftOut = 0;
    if (found) {
      const side = ownSide(found.jump, minutesPerCount(span));
      kept = side === 'before' ? samples.slice(0, found.index) : samples.slice(found.index);
      leftOut = side === 'before' ? found.jump.countsAfter : found.jump.countsBefore;
    }

    const key = `${span.partId} ${span.routingId}`;
    let op = byOp.get(key);
    if (!op) {
      op = {
        span,
        samples: [],
        machines: new Set(),
        jobs: new Set(),
        at: [],
        tasks: [],
        leftOut: 0,
      };
      byOp.set(key, op);
    }
    // A part at a time, by the parts a cycle the count's own task was set to.
    for (const sample of kept) {
      op.samples.push({ minutes: sample.minutes / span.partsPerCount, weight: sample.weight });
      op.at.push(sample.at);
    }
    op.machines.add(machine);
    op.jobs.add(span.job);
    op.leftOut += leftOut;
    op.tasks.push({
      job: span.job,
      taskId: span.taskId,
      machine,
      partsPerCount: span.partsPerCount,
      counts: kept.reduce((sum, sample) => sum + sample.weight, 0),
    });
  }

  const ops = [...byOp.values()].map(
    ({ span, samples, machines: names, jobs, at, tasks, leftOut }) => {
      const taskList = [...tasks].sort(
        (a, b) => a.job - b.job || a.machine.localeCompare(b.machine),
      );
      const partsPerCount = mostCountedPartsPerCount(taskList);
      const perPart = spread(samples);
      return {
        partId: span.partId,
        part: span.part,
        routingId: span.routingId as string,
        op: span.op,
        operation: span.operation,
        minutes: span.minutes,
        partsPerCount,
        fit: fitOf(perPart.middle, span.minutes),
        counts: perPart.weight,
        minutesPerCount: perPart.middle * partsPerCount,
        low: perPart.low * partsPerCount,
        high: perPart.high * partsPerCount,
        machines: [...names].sort(),
        jobs: [...jobs].sort((a, b) => a - b),
        firstAt: new Date(Math.min(...at)).toISOString(),
        lastAt: new Date(Math.max(...at)).toISOString(),
        tasks: taskList,
        leftOut,
      };
    },
  );
  return { ops, running };
}

/** The machine time each routing op has taken a count over the last `days` days. */
export async function getCycleTimes(days: number, now = new Date()): Promise<CycleTimes> {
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
