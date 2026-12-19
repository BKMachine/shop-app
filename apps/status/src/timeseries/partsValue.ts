import type { JobDoc, JobTaskDoc } from '../database/lib/job/job_model.js';
import type { PartDoc, PartRoutingDoc } from '../database/lib/part/part_model.js';

/**
 * Puts a dollar value on the parts a machine counts, from the production task it was running when
 * it counted them. A part is worth the part's shop rate (dollars an hour after material) for the
 * minutes of the op the task is for, so a part's ops add up to its price less material.
 *
 * A routing op's minutes are its cycle time, which is what the machine reports for a part. So when
 * more than one task is open, the machine time a count tells which op ran: the one it is within
 * `CYCLE_TOLERANCE` of, or all of them together when one cycle runs each op. Parts whose time
 * fits none are still valued, at the op closest to it, but marked so the routing or the counter can
 * be checked.
 *
 * A task can say each count is several parts (`partsPerCount`), for a setup that makes more than
 * one a cycle, such as a 2-up fixture or a bar pull. Its counts are valued as that many parts, and
 * a count takes that many of the op's routing minutes.
 */

/** A part's machine time fits an op within this share of the op's routing minutes. */
export const CYCLE_TOLERANCE = 0.2;

/** Parts a machine counted in a stretch of time. */
export interface CountedParts {
  machineId: string;
  /** The middle of the stretch, which is when they are taken to have run. */
  at: number;
  /** What the machine's part counter went up by. */
  parts: number;
  /** Of the counts, those whose machine time is known. */
  timed: number;
  /** The machine time of the `timed` counts, in milliseconds. */
  timedMs: number;
}

/** When a task had a machine running an op of a job, with what one part of it is worth. */
export interface TaskSpan {
  machineId: string;
  from: number;
  /** Infinity while it is still running. */
  to: number;
  job: number;
  /** The task's id within its job. */
  taskId: string;
  /** The task is still open (a run going), so its counts so far aren't final. */
  running: boolean;
  /** The part's id, or '' if the job's part is gone. */
  partId: string;
  part: string;
  op: number | null;
  operation: string;
  /** The routing op's id, or null for a task for the whole job or an op no longer on the routing. */
  routingId: string | null;
  /** The op's routing minutes a part, or null when it has none or isn't on the routing any more. */
  minutes: number | null;
  /** The op is marked as having no cycle time, such as deburr or inspection. */
  noCycleTime: boolean;
  /** Parts each count stands for on the task, from its setup. */
  partsPerCount: number;
  /** Null when the part has no price or cycle time, or the op isn't on its routing any more. */
  unitValue: number | null;
}

export interface JobParts {
  job: number;
  part: string;
  op: number | null;
  operation: string;
  /** What the machine counted for the op. */
  counts: number;
  /** The parts those counts stand for. */
  parts: number;
  value: number;
  /** The op's routing minutes a part, or null when it has none. */
  minutes: number | null;
  unitValue: number | null;
  /** Counted while another task was open on the machine too, so each count went to both. */
  shared: boolean;
  /** Parts whose machine time fit no open op, or all of them together, within the tolerance. */
  mismatched: number;
  /** The machine time of the mismatched parts, in milliseconds. */
  mismatchedMs: number;
}

export interface CountedValue {
  /** What the machine counted while a task was open. */
  parts: number;
  /** Parts more than the counts, from ops whose counts stand for several parts each. */
  extraParts: number;
  value: number;
  jobs: JobParts[];
}

function opMinutes(op: { time?: number; noCycleTime?: boolean }): number {
  return op.noCycleTime ? 0 : Number(op.time) || 0;
}

/**
 * The routing op a task is for, found by its number, or by its name if the routing has been
 * renumbered since. A task for the whole job has none.
 */
export function taskOp(
  task: Pick<JobTaskDoc, 'op' | 'operation'>,
  part: PartDoc,
): PartRoutingDoc | null {
  if (task.op == null) return null;
  const routing = part.routing ?? [];
  return (
    routing.find((candidate) => candidate.op === task.op) ??
    routing.find((candidate) => task.operation && candidate.operation === task.operation) ??
    null
  );
}

/** The minutes of the op a task is for. A task for the whole job is the part's whole routing. */
export function taskMinutes(
  task: Pick<JobTaskDoc, 'op' | 'operation'>,
  part: PartDoc,
): number | null {
  if (task.op == null) {
    const total = (part.routing ?? []).reduce((sum, op) => sum + opMinutes(op), 0);
    return total || null;
  }
  const op = taskOp(task, part);
  return op ? opMinutes(op) || null : null;
}

/** Parts each count stands for on a task, from its setup; 1 when unset. */
export function taskPartsPerCount(task: Pick<JobTaskDoc, 'partsPerCount'>): number {
  const parts = Math.floor(Number(task.partsPerCount));
  return Number.isFinite(parts) && parts >= 1 ? parts : 1;
}

/** What one part from the task is worth, or null if it can't be told. */
export function taskUnitValue(
  task: Pick<JobTaskDoc, 'op' | 'operation'>,
  part: PartDoc | undefined,
  rate: number,
): number | null {
  if (!part || !(rate > 0)) return null;
  const minutes = taskMinutes(task, part);
  return minutes === null ? null : (rate * minutes) / 60;
}

/** The open tasks a stretch's parts are given to, and whether their machine time fit them. */
export interface CycleFit {
  spans: TaskSpan[];
  mismatched: boolean;
}

/** The routing minutes a count of the op takes: its minutes for each part the count stands for. */
export function minutesPerCount(span: Pick<TaskSpan, 'minutes' | 'partsPerCount'>): number | null {
  return span.minutes === null ? null : span.minutes * span.partsPerCount;
}

/**
 * Which of the tasks open on a machine ran its counts, from their machine time a count. Each op
 * alone is weighed, and all of them together as one cycle running each op once; the closest within
 * the tolerance is taken. With no time to go by, or an open op with no minutes that could be the
 * one, the counts go to all of them as before.
 */
export function fitCycle(open: TaskSpan[], machineMinutes: number | null): CycleFit {
  const all = { spans: open, mismatched: false };
  if (machineMinutes === null || !(machineMinutes > 0)) return all;

  const choices = open.length > 1 ? [...open.map((span) => [span]), open] : [open];
  let best: { spans: TaskSpan[]; off: number } | null = null;
  for (const spans of choices) {
    if (spans.some((span) => span.minutes === null)) continue;
    const minutes = spans.reduce((sum, span) => sum + (minutesPerCount(span) ?? 0), 0);
    if (!(minutes > 0)) continue;
    const off = Math.abs(machineMinutes - minutes) / minutes;
    if (!best || off < best.off) best = { spans, off };
  }

  if (!best) return all;
  const mismatched = best.off > CYCLE_TOLERANCE + 1e-9;
  if (mismatched && open.some((span) => span.minutes === null)) return all;
  return { spans: best.spans, mismatched };
}

/**
 * The times each task had its machine running, one per run once a task has been reopened.
 */
export function taskSpans(
  jobs: JobDoc[],
  parts: Map<string, PartDoc>,
  rates: Map<string, number>,
): TaskSpan[] {
  const spans: TaskSpan[] = [];
  for (const job of jobs) {
    const partId = job.part?.toString() ?? '';
    const part = parts.get(partId);
    for (const task of job.productionTasks ?? []) {
      const op = part ? taskOp(task, part) : null;
      const minutes = part ? taskMinutes(task, part) : null;
      const unitValue = taskUnitValue(task, part, rates.get(partId) ?? 0);
      const runs = task.runs?.length ? task.runs : [task];
      for (const run of runs) {
        spans.push({
          machineId: task.machineId,
          from: new Date(run.startedAt).valueOf(),
          to: run.endedAt ? new Date(run.endedAt).valueOf() : Number.POSITIVE_INFINITY,
          job: job.jobNumber,
          taskId: task.id ?? '',
          running: !task.endedAt,
          partId: part ? partId : '',
          part: part?.part ?? job.partNumber ?? '',
          op: task.op ?? null,
          operation: task.operation ?? '',
          routingId: op?._id?.toString() ?? null,
          minutes,
          noCycleTime: Boolean(op?.noCycleTime),
          partsPerCount: taskPartsPerCount(task),
          unitValue,
        });
      }
    }
  }
  return spans;
}

/**
 * Gives counted parts to the tasks open on their machine at the time. When more than one is open,
 * their machine time a count picks the op that ran them (see `fitCycle`).
 */
export function valueCountedParts(
  counted: CountedParts[],
  spans: TaskSpan[],
): Map<CountedParts, CountedValue> {
  const byMachine = new Map<string, TaskSpan[]>();
  for (const span of spans) {
    const list = byMachine.get(span.machineId) ?? [];
    list.push(span);
    byMachine.set(span.machineId, list);
  }

  const result = new Map<CountedParts, CountedValue>();
  for (const entry of counted) {
    const open = (byMachine.get(entry.machineId) ?? []).filter(
      (span) => span.from <= entry.at && entry.at < span.to,
    );
    if (!open.length) continue;
    const msPerCount = entry.timed > 0 ? entry.timedMs / entry.timed : null;
    const fit = fitCycle(open, msPerCount === null ? null : msPerCount / 60000);
    const shared = fit.spans.length > 1;
    const jobs = fit.spans.map((span) => {
      const parts = entry.parts * span.partsPerCount;
      return {
        job: span.job,
        part: span.part,
        op: span.op,
        operation: span.operation,
        counts: entry.parts,
        parts,
        value: (span.unitValue ?? 0) * parts,
        minutes: span.minutes,
        unitValue: span.unitValue,
        shared,
        mismatched: fit.mismatched ? parts : 0,
        mismatchedMs: fit.mismatched && msPerCount !== null ? msPerCount * entry.parts : 0,
      };
    });
    result.set(entry, {
      parts: entry.parts,
      extraParts: Math.max(...jobs.map((job) => job.parts)) - entry.parts,
      value: jobs.reduce((sum, job) => sum + job.value, 0),
      jobs,
    });
  }
  return result;
}

/** Adds up the parts of the same op of the same job. */
export function mergeJobParts(into: JobParts[], jobs: JobParts[]): JobParts[] {
  for (const job of jobs) {
    const same = into.find((other) => other.job === job.job && other.op === job.op);
    if (same) {
      same.counts += job.counts;
      same.parts += job.parts;
      same.value += job.value;
      same.shared ||= job.shared;
      same.mismatched += job.mismatched;
      same.mismatchedMs += job.mismatchedMs;
    } else {
      into.push({ ...job });
    }
  }
  return into;
}

/**
 * Each part's shop rate. A sub-component is usually sold only in its assembly and has no price of
 * its own, so it takes the rate of an assembly it goes into, which counts the sub-component's
 * cycle time in.
 */
export function shopRates(parts: PartDoc[], assemblies: PartDoc[]): Map<string, number> {
  const rates = new Map<string, number>();
  for (const part of parts) {
    const own = Number(part.derived?.shopRate) || 0;
    if (own > 0) {
      rates.set(part._id.toString(), own);
      continue;
    }
    const id = part._id.toString();
    const assembly = assemblies.find(
      (candidate) =>
        (Number(candidate.derived?.shopRate) || 0) > 0 &&
        (candidate.subComponentIds ?? []).some((entry) => entry.partId?.toString() === id),
    );
    rates.set(id, Number(assembly?.derived?.shopRate) || 0);
  }
  return rates;
}
