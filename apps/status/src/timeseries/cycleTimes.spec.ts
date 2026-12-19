jest.mock('./influx.js', () => ({
  bucket: 'cncstatus',
  queryRows: jest.fn(),
  writePoints: jest.fn(),
}));
jest.mock('../machines/index.js', () => ({ __esModule: true, default: new Map() }));
jest.mock('../database/lib/job/job_service.js', () => ({
  __esModule: true,
  default: { taskSpansBetween: jest.fn() },
}));

import {
  findJump,
  getCycleTimes,
  InvalidCycleDaysError,
  summarizeCycleTimes,
} from './cycleTimes.js';
import type { CountedParts, TaskSpan } from './partsValue.js';

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

/** An ended task by default, as only those are summed by op. */
function span(fields: Partial<TaskSpan>): TaskSpan {
  return {
    machineId: 'm1',
    from: 0,
    to: 100 * HOUR,
    job: 156,
    taskId: 't1',
    running: false,
    partId: 'p1',
    part: 'HUB',
    op: 10,
    operation: 'OP1',
    routingId: 'r10',
    minutes: 2.5,
    noCycleTime: false,
    partsPerCount: 1,
    unitValue: 5,
    ...fields,
  };
}

const running = (fields: Partial<TaskSpan>) =>
  span({ to: Number.POSITIVE_INFINITY, running: true, ...fields });

const counted = (at: number, counts: number, minutes: number, machineId = 'm1'): CountedParts => ({
  machineId,
  at,
  parts: counts,
  timed: counts,
  timedMs: counts * minutes * MIN,
});

/** A count a quarter hour from `from`, `times` of them, each taking `minutes`. */
const stretch = (from: number, times: number, minutes: number) =>
  Array.from({ length: times }, (_, at) => counted(from + at * 15 * MIN, 1, minutes));

const name = (id: string) => (id === 'm1' ? 'ML3' : id);
const opsOf = (...args: Parameters<typeof summarizeCycleTimes>) => summarizeCycleTimes(...args).ops;

describe('cycle times by op', () => {
  it('takes the middle machine time a count, and how it compares with the routing', () => {
    const [op] = opsOf(
      [counted(HOUR, 10, 5.8), counted(2 * HOUR, 10, 5.7), counted(3 * HOUR, 1, 30)],
      [span({})],
      name,
    );

    expect(op).toMatchObject({
      partId: 'p1',
      routingId: 'r10',
      fit: 'mismatch',
      counts: 21,
      minutesPerCount: 5.8,
      machines: ['ML3'],
      jobs: [156],
      leftOut: 0,
    });
  });

  it('fits an op whose task says each count stands for several parts', () => {
    const [op] = opsOf([counted(HOUR, 10, 5.8)], [span({ partsPerCount: 2 })], name);
    expect(op).toMatchObject({
      fit: 'fits',
      partsPerCount: 2,
      minutesPerCount: 5.8,
      tasks: [{ job: 156, taskId: 't1', machine: 'ML3', partsPerCount: 2, counts: 10 }],
    });
  });

  it('takes each count a part at a time by its own task, so 1-up and 2-up runs compare', () => {
    const oneUp = span({ job: 150, taskId: 'a', from: 0, to: 10 * HOUR });
    const twoUp = span({ job: 156, taskId: 'b', from: 10 * HOUR, partsPerCount: 2 });
    const [op] = opsOf([counted(HOUR, 10, 2.5), counted(11 * HOUR, 30, 5)], [oneUp, twoUp], name);

    expect(op).toMatchObject({ fit: 'fits', partsPerCount: 2, minutesPerCount: 5 });
    expect(op?.tasks).toEqual([
      expect.objectContaining({ job: 150, partsPerCount: 1, counts: 10 }),
      expect.objectContaining({ job: 156, partsPerCount: 2, counts: 30 }),
    ]);
  });

  it('shows a 2-up run left at 1 a cycle as twice the routing, at 1 a cycle', () => {
    const [op] = opsOf([counted(HOUR, 10, 5)], [span({})], name);
    expect(op).toMatchObject({ fit: 'mismatch', partsPerCount: 1, minutesPerCount: 5 });
  });

  it('marks an op with no routing time as missing', () => {
    const [op] = opsOf([counted(HOUR, 4, 3)], [span({ minutes: null })], name);
    expect(op?.fit).toBe('missing');
  });

  it('only takes stretches where it is plain which op ran', () => {
    const prep = span({ routingId: 'r10', minutes: 5 });
    const op1 = span({ op: 20, taskId: 't2', routingId: 'r20', minutes: 20 });
    const ops = opsOf([counted(HOUR, 3, 21), counted(2 * HOUR, 3, 12)], [prep, op1], name);

    expect(ops).toEqual([expect.objectContaining({ routingId: 'r20', counts: 3, fit: 'fits' })]);
  });

  it('leaves out tasks for the whole job and ops with no cycle time', () => {
    expect(opsOf([counted(HOUR, 3, 5)], [span({ op: null, routingId: null })], name)).toEqual([]);
    expect(opsOf([counted(HOUR, 3, 5)], [span({ noCycleTime: true })], name)).toEqual([]);
  });
});

describe('running tasks', () => {
  it('are not summed by op until they end, but given one at a time', () => {
    const { ops, running: tasks } = summarizeCycleTimes(stretch(HOUR, 12, 5), [running({})], name);

    expect(ops).toEqual([]);
    expect(tasks).toEqual([
      expect.objectContaining({
        job: 156,
        taskId: 't1',
        machine: 'ML3',
        fit: 'mismatch',
        counts: 12,
        minutesPerCount: 5,
        jump: null,
      }),
    ]);
  });

  it('finds where the next job ran on a task that stayed open', () => {
    const counts = [...stretch(0, 20, 2.5), ...stretch(20 * 15 * MIN, 8, 4.5)];
    const [task] = summarizeCycleTimes(counts, [running({})], name).running;

    expect(task?.jump).toEqual({
      at: new Date(20 * 15 * MIN).toISOString(),
      before: 2.5,
      after: 4.5,
      countsBefore: 20,
      countsAfter: 8,
    });
  });
});

describe('a jump in a task', () => {
  const samples = (minutes: number[]) =>
    minutes.map((each, at) => ({ at: at * 15 * MIN, minutes: each, weight: 1 }));

  it('is not found in a steady run', () => {
    expect(findJump(samples(Array(30).fill(2.5)))).toBeNull();
  });

  it('is not found in a few slow cycles while proving out', () => {
    expect(findJump(samples([9, 6, 4, ...Array(30).fill(2.5)]))).toBeNull();
  });

  it('is not found in a change smaller than the jump takes', () => {
    expect(findJump(samples([...Array(15).fill(2.5), ...Array(15).fill(2.9)]))).toBeNull();
  });

  it('is placed at the first count after the change', () => {
    const found = findJump(samples([...Array(12).fill(2.5), 2.6, ...Array(9).fill(5.1), 5]));
    expect(found).toMatchObject({ index: 13, jump: { countsBefore: 13, countsAfter: 10 } });
  });
});

describe('an ended task with a jump', () => {
  it('leaves out the next job counted on it after the changeover', () => {
    const counts = [...stretch(0, 20, 2.5), ...stretch(20 * 15 * MIN, 8, 4.5)];
    const [op] = opsOf(counts, [span({})], name);

    expect(op).toMatchObject({ fit: 'fits', counts: 20, minutesPerCount: 2.5, leftOut: 8 });
  });

  it('leaves out the last job counted on it when it was started early', () => {
    const counts = [...stretch(0, 6, 4.5), ...stretch(6 * 15 * MIN, 20, 2.5)];
    const [op] = opsOf(counts, [span({})], name);

    expect(op).toMatchObject({ fit: 'fits', counts: 20, leftOut: 6 });
  });
});

describe('reading cycle times', () => {
  it('refuses a range it cannot read', async () => {
    await expect(getCycleTimes(0)).rejects.toThrow(InvalidCycleDaysError);
    await expect(getCycleTimes(61)).rejects.toThrow(InvalidCycleDaysError);
  });
});
