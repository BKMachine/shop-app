import { abandonPart, addRun, emptyPartHistory, normalizePartHistory, type Part } from './parts.js';

const S = 1000;
const MIN = 60 * S;

/** Feeds runs a minute apart, and returns every part finished, in order. */
function feed(runs: number[], start = { history: emptyPartHistory(), at: 0 }) {
  let { history, at } = start;
  const parts: Part[] = [];
  for (const run of runs) {
    at += run + MIN;
    const result = addRun(history, run, at);
    history = result.history;
    if (result.part) parts.push(result.part);
  }
  return { parts, history, at };
}

/** ML1's loop: two short runs, then the main run. */
const ML1_PART = [3 * S, 31 * S, 24 * MIN + 17 * S];
/** A job with more steps per part: five short runs between operator steps, then the main run. */
const SIX_RUN_PART = [20 * S, 45 * S, 10 * S, 90 * S, 30 * S, 8 * MIN];

describe('part grouping', () => {
  it('counts each run as its own setup part until it has learned the machine', () => {
    const { parts } = feed(Array(5).fill(24 * S));
    expect(parts).toHaveLength(5);
    expect(parts.every((p) => !p.production && p.reason === 'learning')).toBe(true);
  });

  it('gives one production part per run when each run is a part', () => {
    const { parts } = feed(Array(20).fill(24 * S));
    expect(parts.at(-1)).toMatchObject({
      ms: 24 * S,
      runs: [24 * S],
      production: true,
      confidence: 'high',
    });
  });

  it('adds the short runs before a main run into one part', () => {
    const { parts } = feed(Array(10).fill(ML1_PART).flat());
    const last = parts.at(-1);
    expect(last?.runs).toEqual(ML1_PART);
    expect(last?.ms).toBe(24 * MIN + 51 * S);
    expect(last?.confidence).toBe('high');
  });

  it('takes any number of runs per part, as the job has', () => {
    const { parts } = feed(Array(10).fill(SIX_RUN_PART).flat());
    expect(parts.at(-1)).toMatchObject({
      runs: SIX_RUN_PART,
      production: true,
      confidence: 'high',
    });
  });

  it('gives medium confidence to a part a few percent off the recent ones', () => {
    const warm = feed(Array(12).fill(5 * MIN));
    const { parts } = feed([5 * MIN + 15 * S], warm);
    expect(parts[0]).toMatchObject({ production: true, confidence: 'medium' });
  });

  it('counts a main run that matches nothing recent as setup', () => {
    const warm = feed(Array(12).fill(5 * MIN));
    const { parts } = feed([8 * MIN], warm);
    expect(parts[0]).toMatchObject({ production: false, confidence: 'low', reason: 'no-repeat' });
  });

  it('counts a prove-out as setup when its total differs, though its main run repeats', () => {
    const warm = feed(Array(10).fill(ML1_PART).flat());
    // The usual main run, after several minutes of trial runs.
    const { parts } = feed([2 * MIN, 3 * MIN, 1 * MIN, 24 * MIN + 17 * S], warm);
    expect(parts[0]).toMatchObject({ production: false, reason: 'no-repeat' });
  });

  it('settles on a new, longer job once its parts repeat', () => {
    const warm = feed(Array(12).fill(5 * MIN));
    const { parts } = feed(Array(10).fill(8 * MIN), warm);
    expect(parts.slice(0, 3).every((p) => !p.production)).toBe(true);
    expect(parts.at(-1)).toMatchObject({ production: true, confidence: 'high' });
  });

  it('relearns when the job changes to a much shorter main run', () => {
    const warm = feed(Array(12).fill(10 * MIN));
    const { parts } = feed(Array(30).fill(2 * MIN), warm);
    expect(parts[0]).toMatchObject({ production: false, reason: 'no-main' });
    expect(parts.at(-1)).toMatchObject({ runs: [2 * MIN], production: true });
  });

  it('leaves runs from hours before out of the next part', () => {
    const warm = feed(Array(10).fill(ML1_PART).flat());
    // Two short runs in the evening, then the main run the next morning.
    const { history, at } = feed(ML1_PART.slice(0, 2), warm);
    const { part } = addRun(history, ML1_PART[2] ?? 0, at + 12 * 60 * MIN);
    expect(part?.runs).toEqual([ML1_PART[2]]);
  });

  it('drops the part in progress when a run is lost', () => {
    const warm = feed(Array(10).fill(ML1_PART).flat());
    const { history } = feed(ML1_PART.slice(0, 2), warm);
    expect(abandonPart(history).partRuns).toEqual([]);
  });

  it('starts empty from a saved history that is unusable', () => {
    expect(
      normalizePartHistory({ runs: 'x', mains: [Number.NaN, -1], parts: null, lastRunEnd: 'y' }),
    ).toEqual(emptyPartHistory());
  });
});
