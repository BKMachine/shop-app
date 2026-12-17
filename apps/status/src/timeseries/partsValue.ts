import type { JobDoc, JobTaskDoc } from '../database/lib/job/job_model.js';
import type { PartDoc } from '../database/lib/part/part_model.js';

/**
 * Puts a dollar value on the parts a machine counts, from the production task it was running when
 * it counted them. A part is worth the part's shop rate (dollars an hour after material) for the
 * minutes of the op the task is for, so a part's ops add up to its price less material.
 */

/** Parts a machine counted in a stretch of time. */
export interface CountedParts {
  machineId: string;
  /** The middle of the stretch, which is when they are taken to have been made. */
  at: number;
  parts: number;
}

/** When a task had a machine running an op of a job, with what one part of it is worth. */
export interface TaskSpan {
  machineId: string;
  from: number;
  /** Infinity while it is still running. */
  to: number;
  job: number;
  part: string;
  op: number | null;
  operation: string;
  /** Null when the part has no price or cycle time, or the op isn't on its routing any more. */
  unitValue: number | null;
}

export interface JobParts {
  job: number;
  part: string;
  op: number | null;
  operation: string;
  parts: number;
  value: number;
  unitValue: number | null;
  /** Counted while another task was open on the machine too, so each count went to both. */
  shared: boolean;
}

export interface CountedValue {
  /** Parts counted while a task was open. */
  parts: number;
  value: number;
  jobs: JobParts[];
}

function opMinutes(op: { time?: number; noCycleTime?: boolean }): number {
  return op.noCycleTime ? 0 : Number(op.time) || 0;
}

/**
 * The minutes of the op a task is for. A task for the whole job is the part's whole routing. An op
 * is found by its number, or by its name if the routing has been renumbered since.
 */
export function taskMinutes(
  task: Pick<JobTaskDoc, 'op' | 'operation'>,
  part: PartDoc,
): number | null {
  const routing = part.routing ?? [];
  if (task.op == null) {
    const total = routing.reduce((sum, op) => sum + opMinutes(op), 0);
    return total || null;
  }
  const op =
    routing.find((candidate) => candidate.op === task.op) ??
    routing.find((candidate) => task.operation && candidate.operation === task.operation);
  return op ? opMinutes(op) || null : null;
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
      const unitValue = taskUnitValue(task, part, rates.get(partId) ?? 0);
      const runs = task.runs?.length ? task.runs : [task];
      for (const run of runs) {
        spans.push({
          machineId: task.machineId,
          from: new Date(run.startedAt).valueOf(),
          to: run.endedAt ? new Date(run.endedAt).valueOf() : Number.POSITIVE_INFINITY,
          job: job.jobNumber,
          part: part?.part ?? job.partNumber ?? '',
          op: task.op ?? null,
          operation: task.operation ?? '',
          unitValue,
        });
      }
    }
  }
  return spans;
}

/**
 * Gives counted parts to the tasks open on their machine at the time. When more than one is open,
 * each count goes to all of them, as one cycle is taken to have run each op once.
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
    const shared = open.length > 1;
    const jobs = open.map((span) => ({
      job: span.job,
      part: span.part,
      op: span.op,
      operation: span.operation,
      parts: entry.parts,
      value: (span.unitValue ?? 0) * entry.parts,
      unitValue: span.unitValue,
      shared,
    }));
    result.set(entry, {
      parts: entry.parts,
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
      same.parts += job.parts;
      same.value += job.value;
      same.shared ||= job.shared;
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
