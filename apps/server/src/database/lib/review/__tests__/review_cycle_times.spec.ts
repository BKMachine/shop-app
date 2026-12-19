/// <reference types="jest" />

import {
  compareWarnings,
  cycleTimeData,
  cycleTimeKey,
  cycleTimeTitle,
  cycleTimeWarning,
  isRaisable,
  type OpCycleTimes,
  planCycleTimeReview,
  type RunningTaskCycleTimes,
  suggestedPartsPerCount,
} from '../review_cycle_times.js';

function task(fields: Partial<RunningTaskCycleTimes> = {}): RunningTaskCycleTimes {
  return {
    job: 155,
    taskId: 't1',
    machine: 'DT6',
    partId: 'p1',
    part: 'HUB',
    routingId: 'r10',
    op: 10,
    operation: 'OP1',
    minutes: 3,
    partsPerCount: 1,
    fit: 'fits',
    counts: 40,
    minutesPerCount: 3.05,
    low: 3,
    high: 3.1,
    firstAt: '2026-12-17T08:00:00.000Z',
    lastAt: '2026-12-17T20:00:00.000Z',
    jump: null,
    ...fields,
  };
}

function op(fields: Partial<OpCycleTimes> = {}): OpCycleTimes {
  return {
    partId: 'p1',
    part: 'HUB',
    routingId: 'r10',
    op: 10,
    operation: 'OP1',
    minutes: 2.5,
    partsPerCount: 1,
    fit: 'mismatch',
    counts: 76,
    minutesPerCount: 5.8,
    low: 5.79,
    high: 5.81,
    machines: ['ML3'],
    jobs: [156],
    firstAt: '2026-12-17T08:00:00.000Z',
    lastAt: '2026-12-17T20:00:00.000Z',
    ...fields,
  };
}

describe('cycle time reviews', () => {
  it('are named by the part and its routing op', () => {
    expect(cycleTimeKey(op())).toBe('cycle-time:p1:r10');
    expect(cycleTimeTitle(op())).toBe('HUB op 10 OP1');
  });

  it('are raised for a steady, plentiful time that does not fit or is missing', () => {
    expect(isRaisable(op())).toBe(true);
    expect(isRaisable(op({ fit: 'missing', minutes: null }))).toBe(true);
    expect(isRaisable(op({ fit: 'fits' }))).toBe(false);
    expect(isRaisable(op({ counts: 9 }))).toBe(false);
    expect(isRaisable(op({ low: 4, high: 8 }))).toBe(false);
  });

  it('suggest a count stands for a whole number of parts when it takes that many routing cycles', () => {
    expect(suggestedPartsPerCount(op())).toBe(2);
    expect(suggestedPartsPerCount(op({ minutes: 5, minutesPerCount: 30 }))).toBe(6);
    expect(suggestedPartsPerCount(op({ minutes: 4.28, minutesPerCount: 6.25 }))).toBe(1);
    expect(suggestedPartsPerCount(op({ minutes: null }))).toBe(1);
    expect(cycleTimeData(op()).suggestedPartsPerCount).toBe(2);
  });

  describe('planning', () => {
    it('creates one for a new op and keeps an open one up to date', () => {
      expect(planCycleTimeReview(null, op())).toBe('create');
      expect(planCycleTimeReview({ status: 'open' }, op())).toBe('update');
      expect(planCycleTimeReview({ status: 'open' }, op({ counts: 3 }))).toBe('update');
      expect(planCycleTimeReview(null, op({ counts: 3 }))).toBe('none');
    });

    it('resolves an open one once the routing fits', () => {
      expect(planCycleTimeReview({ status: 'open' }, op({ fit: 'fits' }))).toBe('resolve');
      expect(planCycleTimeReview({ status: 'dismissed' }, op({ fit: 'fits' }))).toBe('none');
    });

    it('brings back a closed one only once its time has moved well away', () => {
      const dismissed = { status: 'dismissed' as const, resolvedAtValue: 5.8 };
      expect(planCycleTimeReview(dismissed, op({ minutesPerCount: 6.2 }))).toBe('none');
      expect(planCycleTimeReview(dismissed, op({ minutesPerCount: 7.5 }))).toBe('reopen');
      expect(planCycleTimeReview({ status: 'resolved' }, op())).toBe('reopen');
    });
  });
});

describe('running task warnings', () => {
  const jump = {
    at: '2026-12-17T14:00:00.000Z',
    before: 3,
    after: 4.5,
    countsBefore: 30,
    countsAfter: 8,
  };

  it('are not given for a task that fits', () => {
    expect(cycleTimeWarning(task())).toBeNull();
  });

  it("are given for a jump in a task's time, even one that fits so far", () => {
    expect(cycleTimeWarning(task({ jump }))).toMatchObject({ kind: 'jump', key: '155:t1', jump });
  });

  it('are given for a steady run off the routing, with the parts per cycle it looks to make', () => {
    const warning = cycleTimeWarning(
      task({ fit: 'mismatch', minutesPerCount: 6, low: 5.95, high: 6.05 }),
    );
    expect(warning).toMatchObject({ kind: 'off-routing', suggestedPartsPerCount: 2 });
  });

  it('wait for enough steady counts before calling a task off the routing', () => {
    expect(cycleTimeWarning(task({ fit: 'mismatch', counts: 4, minutesPerCount: 6 }))).toBeNull();
    expect(
      cycleTimeWarning(task({ fit: 'mismatch', minutesPerCount: 6, low: 3, high: 9 })),
    ).toBeNull();
  });

  it('are given for a steady run with no routing time to go by', () => {
    expect(cycleTimeWarning(task({ fit: 'missing', minutes: null }))).toMatchObject({
      kind: 'missing',
      suggestedPartsPerCount: 1,
    });
    expect(cycleTimeWarning(task({ fit: 'missing', minutes: null, counts: 4 }))).toBeNull();
  });

  it('list jumps first, then those off the routing, then those with no time, each by machine', () => {
    const missing = cycleTimeWarning(task({ machine: 'S1', fit: 'missing', minutes: null }));
    const off = (machine: string) =>
      cycleTimeWarning(
        task({ machine, fit: 'mismatch', minutesPerCount: 6, low: 5.95, high: 6.05 }),
      );
    const list = [missing, off('S10'), off('S2'), cycleTimeWarning(task({ machine: 'S9', jump }))];
    expect(
      list
        .filter((each) => each !== null)
        .sort(compareWarnings)
        .map((each) => each.machine),
    ).toEqual(['S9', 'S2', 'S10', 'S1']);
  });
});
