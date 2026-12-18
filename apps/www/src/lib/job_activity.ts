// TODO: list idle jobs and stale due dates (isStaleDueDate in job_dates.ts) in the Review queue,
// so someone is asked to close or update them. Not built yet; agreed 2026-12-18.

/** An in-process job with nothing on a machine for this many days is flagged as idle. */
export const IDLE_JOB_DAYS = 14;

export type JobActivityInput = Pick<
  Job,
  'status' | 'startedOn' | 'productionTasks' | 'shipmentRecords'
>;

function toTime(value: string | Date | null | undefined) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/** The latest time anything happened on the job: a machine start or stop, a shipment, or its start date. */
export function lastJobActivity(job: JobActivityInput): Date | null {
  const times: Array<number | null> = [toTime(job.startedOn)];

  for (const task of job.productionTasks ?? []) {
    times.push(toTime(task.startedAt), toTime(task.endedAt));
    for (const run of task.runs ?? []) {
      times.push(toTime(run.startedAt), toTime(run.endedAt));
    }
  }
  for (const record of job.shipmentRecords ?? []) {
    times.push(toTime(record.shippedAt));
  }

  const latest = Math.max(...times.filter((time): time is number => time !== null));
  return Number.isFinite(latest) ? new Date(latest) : null;
}

/**
 * Set when the job is in process, nothing is running on a machine, and nothing has happened
 * for IDLE_JOB_DAYS or more.
 */
export function jobIdleInfo(job: JobActivityInput, now = new Date()) {
  if (job.status !== 'in_process') return null;
  if ((job.productionTasks ?? []).some((task) => !task.endedAt)) return null;

  const lastActivity = lastJobActivity(job);
  if (!lastActivity) return null;

  const days = Math.floor((now.getTime() - lastActivity.getTime()) / 86400000);
  return days >= IDLE_JOB_DAYS ? { days, lastActivity } : null;
}
