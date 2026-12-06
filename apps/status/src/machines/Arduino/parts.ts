/**
 * Groups an Arduino machine's runs (green periods) into parts, and tells production parts from
 * setup. The boards only see the stack light, so a part has to be worked out from the runs.
 *
 * A job can take any number of runs per part, with operator waits between them as long as the waits
 * between parts (ML1 ran 0:03 + 0:31 + 24:17). So parts aren't split by gaps or by a set number of
 * runs: a part ends when a main run ends, and shorter runs before it belong to it. A main run is at
 * least half the job's usual main run, learned from the machine's own runs so it follows job changes.
 * A part is production when it repeats the recent ones: both its main run and its total time.
 * Checked against two weeks of logged runs (2026-11-20 to 2026-12-05).
 */

/** Runs kept for learning a job from scratch. */
const RUN_WINDOW = 20;
/** Runs needed before anything is known. Until then each run is its own part. */
const MIN_RUNS_LEARNED = 5;
/** Before the main runs are known, the usual main run is taken as this percentile of recent runs. */
const LEARNING_PERCENTILE = 0.9;
/** A run at least this share of the usual main run is a main run, and ends a part. */
const MAIN_SHARE = 0.5;

/** Main runs, and production part times, compared with. */
const COMPARE_WINDOW = 5;
/** Earlier main runs, or part times, needed to compare with. */
const MIN_TO_COMPARE = 3;
/**
 * A production part is within this share of the recent ones, in both its main run and its total.
 * Production repeats to the second (ML1 24:48 to 24:52 all week); a prove-out varies by minutes.
 */
const TOLERANCE = 0.1;
/** Within this share on both counts is high confidence. */
const HIGH_CONFIDENCE_TOLERANCE = 0.02;
/**
 * Runs adding up to more than this many usual main runs with no main run among them mean the job has
 * changed to one with a much shorter main run. They end as a setup part, and the job is relearned.
 */
const NO_MAIN_LIMIT = 2;
/** Runs this far apart aren't one part, such as runs left from the night before. */
const MAX_PART_GAP_MS = 2 * 60 * 60 * 1000;

/** A finished part, as `DerivedCycle` without the time it ended. */
export type Part = Omit<DerivedCycle, 'endedAt'>;

export function emptyPartHistory(): PartHistory {
  return { runs: [], mains: [], parts: [], partRuns: [], lastRunEnd: null };
}

/** A saved history, or an empty one if what was saved isn't usable. */
export function normalizePartHistory(value: unknown): PartHistory {
  const v = value as Partial<PartHistory> | null | undefined;
  const times = (xs: unknown) =>
    Array.isArray(xs) ? xs.filter((x): x is number => Number.isFinite(x) && x > 0) : [];
  return {
    runs: times(v?.runs).slice(-RUN_WINDOW),
    mains: times(v?.mains).slice(-COMPARE_WINDOW),
    parts: times(v?.parts).slice(-COMPARE_WINDOW),
    partRuns: times(v?.partRuns),
    lastRunEnd: Number.isFinite(v?.lastRunEnd) ? (v?.lastRunEnd as number) : null,
  };
}

/** The run in progress was lost, so the part it belonged to can't be timed. */
export function abandonPart(history: PartHistory): PartHistory {
  return { ...history, partRuns: [] };
}

/**
 * Adds a finished run. Returns the new history, and the part the run finished, if it finished one.
 */
export function addRun(
  history: PartHistory,
  runMs: number,
  endedAt: number,
): { history: PartHistory; part: Part | null } {
  const startedAt = endedAt - runMs;
  // Runs left from long before, such as the night before, belong to no part.
  const stale = history.lastRunEnd !== null && startedAt - history.lastRunEnd > MAX_PART_GAP_MS;
  const partRuns = [...(stale ? [] : history.partRuns), runMs];
  const runs = [...history.runs, runMs].slice(-RUN_WINDOW);
  const next: PartHistory = { ...history, runs, partRuns: [], lastRunEnd: endedAt };

  if (history.runs.length < MIN_RUNS_LEARNED) {
    return { history: next, part: setupPart(partRuns, 'learning') };
  }

  const usualMain = usualMainRun(history);
  if (runMs < MAIN_SHARE * usualMain) {
    if (sum(partRuns) <= NO_MAIN_LIMIT * usualMain)
      return { history: { ...next, partRuns }, part: null };
    // No main run came: the job now has a much shorter one. Relearn from the latest runs.
    return {
      history: { ...next, runs: partRuns.slice(-RUN_WINDOW), mains: [], parts: [] },
      part: setupPart(partRuns, 'no-main'),
    };
  }

  const total = sum(partRuns);
  const mainOff = deviation(history.mains, runMs);
  const partOff = deviation(history.parts, total);
  next.mains = [...history.mains, runMs].slice(-COMPARE_WINDOW);
  if (mainOff === null || mainOff > TOLERANCE) {
    return { history: next, part: setupPart(partRuns, 'no-repeat') };
  }
  // The main run repeats, so this is the job's usual part shape, even while its total settles.
  next.parts = [...history.parts, total].slice(-COMPARE_WINDOW);
  if (partOff !== null && partOff > TOLERANCE) {
    return { history: next, part: setupPart(partRuns, 'no-repeat') };
  }
  const high =
    mainOff <= HIGH_CONFIDENCE_TOLERANCE &&
    partOff !== null &&
    partOff <= HIGH_CONFIDENCE_TOLERANCE;
  return {
    history: next,
    part: { ms: total, runs: partRuns, production: true, confidence: high ? 'high' : 'medium' },
  };
}

/** The job's usual main run: from its main runs once known, otherwise from its longer runs. */
function usualMainRun(history: PartHistory): number {
  if (history.mains.length >= MIN_TO_COMPARE) return median(history.mains);
  const sorted = [...history.runs].sort((a, b) => a - b);
  return sorted[Math.floor(LEARNING_PERCENTILE * (sorted.length - 1))] ?? 0;
}

/**
 * How far a time is from the recent ones, as a share of them, or null if there aren't enough to
 * compare. A job in production repeats closely.
 */
function deviation(recent: number[], ms: number): number | null {
  if (recent.length < MIN_TO_COMPARE) return null;
  const usual = median(recent);
  return Math.abs(ms - usual) / usual;
}

function setupPart(partRuns: number[], reason: PartSetupReason): Part {
  return { ms: sum(partRuns), runs: partRuns, production: false, confidence: 'low', reason };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const upper = s[mid] ?? 0;
  return s.length % 2 ? upper : ((s[mid - 1] ?? upper) + upper) / 2;
}

function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
