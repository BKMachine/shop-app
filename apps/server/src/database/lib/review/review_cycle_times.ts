/**
 * Turns the machine time each routing op has taken a count, from the status app, into cycle time
 * reviews: an op whose routing is well away from what its machines take, or that has no cycle time
 * at all. These decide what to do; the service does it.
 */

/** One op's machine times, as the status app's `/stats/cycle-times` gives them. */
export interface OpCycleTimes {
  partId: string;
  part: string;
  routingId: string;
  op: number | null;
  operation: string;
  minutes: number | null;
  partsPerCount: number;
  fit: 'fits' | 'mismatch' | 'missing';
  counts: number;
  minutesPerCount: number;
  low: number;
  high: number;
  machines: string[];
  jobs: number[];
  firstAt: string;
  lastAt: string;
  /** The tasks the counts came from; absent from a status app older than this. */
  tasks?: CycleTimeReviewTask[];
}

/** Counts needed before an op's machine time is trusted enough to raise. */
export const MIN_COUNTS = 10;
/** The middle half of its counts within this factor of each other, so the time is steady. */
export const MAX_SPREAD = 1.25;
/** One approved or dismissed is raised again only once its time moves this share from then. */
export const REOPEN_CHANGE = 0.2;
/** A count is taken as a whole number of parts when within this share of it. */
const WHOLE_PARTS_TOLERANCE = 0.2;

export function cycleTimeKey(op: Pick<OpCycleTimes, 'partId' | 'routingId'>): string {
  return `cycle-time:${op.partId}:${op.routingId}`;
}

export function cycleTimeTitle(op: Pick<OpCycleTimes, 'part' | 'op' | 'operation'>): string {
  const name = [op.op === null ? '' : `op ${op.op}`, op.operation].filter(Boolean).join(' ');
  return name ? `${op.part} ${name}` : op.part;
}

/** Whether an op's machine time is steady and plentiful enough to raise, and doesn't fit. */
export function isRaisable(op: OpCycleTimes): boolean {
  return (
    op.fit !== 'fits' &&
    op.counts >= MIN_COUNTS &&
    op.low > 0 &&
    op.minutesPerCount > 0 &&
    op.high / op.low <= MAX_SPREAD
  );
}

/**
 * Parts a count looks to stand for: how many of the routing's minutes a part a count takes, when
 * that is near a whole number of 2 or more. 1 when there is no routing time to go by or it isn't.
 */
export function suggestedPartsPerCount(op: Pick<OpCycleTimes, 'minutes' | 'minutesPerCount'>) {
  if (!op.minutes || !(op.minutes > 0)) return 1;
  const ratio = op.minutesPerCount / op.minutes;
  const parts = Math.round(ratio);
  return parts >= 2 && Math.abs(ratio - parts) <= WHOLE_PARTS_TOLERANCE * parts ? parts : 1;
}

export function cycleTimeData(op: OpCycleTimes): CycleTimeReviewData {
  return {
    partId: op.partId,
    part: op.part,
    routingId: op.routingId,
    op: op.op,
    operation: op.operation,
    minutes: op.minutes,
    partsPerCount: op.partsPerCount,
    fit: op.fit === 'missing' ? 'missing' : 'mismatch',
    counts: op.counts,
    minutesPerCount: op.minutesPerCount,
    low: op.low,
    high: op.high,
    machines: op.machines,
    jobs: op.jobs,
    firstAt: op.firstAt,
    lastAt: op.lastAt,
    suggestedPartsPerCount: suggestedPartsPerCount(op),
    tasks: op.tasks ?? [],
  };
}

export type CycleTimePlan = 'create' | 'update' | 'reopen' | 'resolve' | 'none';

/**
 * What to do with an op's latest machine time, given the review already raised for it, if any. An
 * open one is kept up to date, and closed once the routing fits. One approved or dismissed comes
 * back only when the time has moved well away from what it was then.
 */
export function planCycleTimeReview(
  existing: { status: ReviewStatus; resolvedAtValue?: number | null } | null,
  op: OpCycleTimes,
): CycleTimePlan {
  if (op.fit === 'fits') return existing?.status === 'open' ? 'resolve' : 'none';
  if (!isRaisable(op)) return existing?.status === 'open' ? 'update' : 'none';
  if (!existing) return 'create';
  if (existing.status === 'open') return 'update';

  const then = existing.resolvedAtValue;
  if (!then || !(then > 0)) return existing.status === 'resolved' ? 'reopen' : 'none';
  return Math.abs(op.minutesPerCount - then) / then > REOPEN_CHANGE ? 'reopen' : 'none';
}
