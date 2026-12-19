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

import { getCycleTimes, InvalidCycleDaysError, summarizeCycleTimes } from './cycleTimes.js';
import type { CountedParts, TaskSpan } from './partsValue.js';

const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;

function span(fields: Partial<TaskSpan>): TaskSpan {
  return {
    machineId: 'm1',
    from: 0,
    to: Number.POSITIVE_INFINITY,
    job: 156,
    taskId: 't1',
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

const counted = (at: number, counts: number, minutes: number, machineId = 'm1'): CountedParts => ({
  machineId,
  at,
  parts: counts,
  timed: counts,
  timedMs: counts * minutes * MIN,
});

const name = (id: string) => (id === 'm1' ? 'ML3' : id);

describe('cycle times by op', () => {
  it('takes the middle machine time a count, and how it compares with the routing', () => {
    const [op] = summarizeCycleTimes(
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
    });
  });

  it('fits an op whose task says each count stands for several parts', () => {
    const [op] = summarizeCycleTimes([counted(HOUR, 10, 5.8)], [span({ partsPerCount: 2 })], name);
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
    const [op] = summarizeCycleTimes(
      [counted(HOUR, 10, 2.5), counted(11 * HOUR, 30, 5)],
      [oneUp, twoUp],
      name,
    );

    expect(op).toMatchObject({ fit: 'fits', partsPerCount: 2, minutesPerCount: 5 });
    expect(op?.tasks).toEqual([
      expect.objectContaining({ job: 150, partsPerCount: 1, counts: 10 }),
      expect.objectContaining({ job: 156, partsPerCount: 2, counts: 30 }),
    ]);
  });

  it('shows a 2-up run left at 1 a cycle as twice the routing, at 1 a cycle', () => {
    const [op] = summarizeCycleTimes([counted(HOUR, 10, 5)], [span({})], name);
    expect(op).toMatchObject({ fit: 'mismatch', partsPerCount: 1, minutesPerCount: 5 });
  });

  it('marks an op with no routing time as missing', () => {
    const [op] = summarizeCycleTimes([counted(HOUR, 4, 3)], [span({ minutes: null })], name);
    expect(op?.fit).toBe('missing');
  });

  it('only takes stretches where it is plain which op ran', () => {
    const prep = span({ routingId: 'r10', minutes: 5 });
    const op1 = span({ op: 20, routingId: 'r20', minutes: 20 });
    const ops = summarizeCycleTimes(
      [counted(HOUR, 3, 21), counted(2 * HOUR, 3, 12)],
      [prep, op1],
      name,
    );

    expect(ops).toEqual([expect.objectContaining({ routingId: 'r20', counts: 3, fit: 'fits' })]);
  });

  it('leaves out tasks for the whole job and ops with no cycle time', () => {
    expect(
      summarizeCycleTimes([counted(HOUR, 3, 5)], [span({ op: null, routingId: null })], name),
    ).toEqual([]);
    expect(summarizeCycleTimes([counted(HOUR, 3, 5)], [span({ noCycleTime: true })], name)).toEqual(
      [],
    );
  });

  it('refuses a range it cannot read', async () => {
    await expect(getCycleTimes(0)).rejects.toThrow(InvalidCycleDaysError);
    await expect(getCycleTimes(61)).rejects.toThrow(InvalidCycleDaysError);
  });
});
