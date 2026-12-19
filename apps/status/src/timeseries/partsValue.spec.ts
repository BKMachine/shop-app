import { Types } from 'mongoose';
import type { JobDoc } from '../database/lib/job/job_model.js';
import type { PartDoc } from '../database/lib/part/part_model.js';
import {
  type CountedParts,
  fitCycle,
  mergeJobParts,
  shopRates,
  type TaskSpan,
  taskSpans,
  taskUnitValue,
  valueCountedParts,
} from './partsValue.js';

const HOUR = 60 * 60 * 1000;

function part(fields: Partial<PartDoc> = {}): PartDoc {
  return {
    _id: new Types.ObjectId(),
    part: 'HUB',
    price: 225,
    routing: [
      { op: 10, operation: 'Stock Prep', time: 3 },
      { op: 20, operation: 'OP1', time: 42 },
      { op: 30, operation: 'Deburr', time: 5, noCycleTime: true },
    ],
    derived: { shopRate: 120 },
    ...fields,
  };
}

function span(fields: Partial<TaskSpan>): TaskSpan {
  return {
    machineId: 'm1',
    from: 0,
    to: Number.POSITIVE_INFINITY,
    job: 169,
    taskId: 't1',
    running: true,
    partId: 'p1',
    part: 'HUB',
    op: 10,
    operation: 'Stock Prep',
    routingId: 'r10',
    minutes: 3,
    noCycleTime: false,
    partsPerCount: 1,
    unitValue: 6,
    ...fields,
  };
}

describe('what one part of a task is worth', () => {
  it("is the part's shop rate for the op's minutes", () => {
    expect(taskUnitValue({ op: 20 }, part(), 120)).toBe(84);
  });

  it('finds an op renumbered since by its name', () => {
    expect(taskUnitValue({ op: 40, operation: 'OP1' }, part(), 120)).toBe(84);
  });

  it('is the whole routing for a task for the whole job, leaving out untimed ops', () => {
    expect(taskUnitValue({ op: null }, part(), 120)).toBe(90);
  });

  it("can't be told without a rate, an op on the routing or a timed op", () => {
    expect(taskUnitValue({ op: 20 }, part(), 0)).toBeNull();
    expect(taskUnitValue({ op: 90, operation: 'Gone' }, part(), 120)).toBeNull();
    expect(taskUnitValue({ op: 30 }, part(), 120)).toBeNull();
    expect(taskUnitValue({ op: 20 }, undefined, 120)).toBeNull();
  });
});

describe('shop rates', () => {
  it("are a part's own", () => {
    const own = part();
    expect(shopRates([own], []).get(own._id.toString())).toBe(120);
  });

  it("are an assembly's for a sub-component with no price of its own", () => {
    const sub = part({ price: 0, derived: { shopRate: 0 } });
    const assembly = part({
      derived: { shopRate: 95 },
      subComponentIds: [{ partId: sub._id, qty: 2 }],
    });
    expect(shopRates([sub], [assembly]).get(sub._id.toString())).toBe(95);
  });
});

describe('task spans', () => {
  it('are one per run once a task has been reopened, open while it runs', () => {
    const hub = part();
    const job = {
      _id: new Types.ObjectId(),
      jobNumber: 169,
      part: hub._id,
      partNumber: 'HUB',
      productionTasks: [
        {
          machineId: 'm1',
          op: 20,
          operation: 'OP1',
          startedAt: new Date(0),
          endedAt: null,
          runs: [
            { startedAt: new Date(0), endedAt: new Date(HOUR) },
            { startedAt: new Date(2 * HOUR), endedAt: null },
          ],
        },
      ],
    } as JobDoc;

    const spans = taskSpans([job], new Map([[hub._id.toString(), hub]]), shopRates([hub], []));

    expect(spans).toEqual([
      expect.objectContaining({ from: 0, to: HOUR, job: 169, op: 20, minutes: 42, unitValue: 84 }),
      expect.objectContaining({ from: 2 * HOUR, to: Number.POSITIVE_INFINITY }),
    ]);
  });
});

describe('valuing counted parts', () => {
  const counted = (at: number, parts = 4, machineId = 'm1', minutesPerPart = 0): CountedParts => ({
    machineId,
    at,
    parts,
    timed: minutesPerPart ? parts : 0,
    timedMs: minutesPerPart * parts * 60000,
  });

  it('gives parts to the task open on their machine at the time', () => {
    const entry = counted(HOUR);
    const result = valueCountedParts([entry], [span({ to: 2 * HOUR })]);

    expect(result.get(entry)).toEqual({
      parts: 4,
      extraParts: 0,
      value: 24,
      jobs: [expect.objectContaining({ job: 169, op: 10, parts: 4, value: 24, shared: false })],
    });
  });

  it('leaves out parts with no task open, before, after or on another machine', () => {
    const spans = [span({ from: HOUR, to: 2 * HOUR })];
    const before = counted(0);
    const atEnd = counted(2 * HOUR);
    const elsewhere = counted(HOUR, 4, 'm2');

    expect(valueCountedParts([before, atEnd, elsewhere], spans).size).toBe(0);
  });

  it('gives each count to every task open at once when its machine time is not known', () => {
    const entry = counted(HOUR, 2);
    const spans = [span({}), span({ op: 40, operation: 'OP2', unitValue: 46 })];

    const valued = valueCountedParts([entry], spans).get(entry);

    expect(valued?.value).toBe(104);
    expect(valued?.parts).toBe(2);
    expect(valued?.jobs.every((job) => job.shared)).toBe(true);
  });

  it('gives parts to the open op their machine time fits, and only to it', () => {
    const entry = counted(HOUR, 3, 'm1', 20);
    const spans = [
      span({ minutes: 5, unitValue: 10 }),
      span({ op: 20, operation: 'OP1', minutes: 20, unitValue: 40 }),
    ];

    const valued = valueCountedParts([entry], spans).get(entry);

    expect(valued?.value).toBe(120);
    expect(valued?.jobs).toEqual([
      expect.objectContaining({ op: 20, parts: 3, shared: false, mismatched: 0 }),
    ]);
  });

  it('values parts whose time fits no op at the closest, marking them', () => {
    const entry = counted(HOUR, 2, 'm1', 30);
    const valued = valueCountedParts([entry], [span({ minutes: 5, unitValue: 10 })]).get(entry);

    expect(valued?.value).toBe(20);
    expect(valued?.jobs).toEqual([
      expect.objectContaining({ mismatched: 2, mismatchedMs: 60 * 60000 }),
    ]);
  });

  it('values each count of an op that counts several parts at once as that many parts', () => {
    const entry = counted(HOUR, 3, 'm1', 5.8);
    const barPull = span({ minutes: 2.5, partsPerCount: 2, unitValue: 5 });

    const valued = valueCountedParts([entry], [barPull]).get(entry);

    expect(valued).toMatchObject({ parts: 3, extraParts: 3, value: 30 });
    expect(valued?.jobs).toEqual([expect.objectContaining({ counts: 3, parts: 6, mismatched: 0 })]);
  });

  it('counts parts of a task with no value at nothing', () => {
    const entry = counted(HOUR);
    const valued = valueCountedParts([entry], [span({ unitValue: null })]).get(entry);
    expect(valued?.value).toBe(0);
    expect(valued?.jobs[0]?.unitValue).toBeNull();
  });
});

describe('merging job parts', () => {
  it('adds up the same op of the same job, keeping that any was shared', () => {
    const base = { job: 169, part: 'HUB', operation: 'OP1', minutes: 3, unitValue: 6, counts: 1 };
    const fit = { mismatched: 0, mismatchedMs: 0 };
    const merged = mergeJobParts(
      [{ ...base, ...fit, op: 10, parts: 2, value: 12, shared: false }],
      [
        { ...base, op: 10, parts: 3, value: 18, shared: true, mismatched: 3, mismatchedMs: 900 },
        { ...base, ...fit, op: 20, parts: 1, value: 84, shared: false },
      ],
    );

    expect(merged).toEqual([
      expect.objectContaining({ op: 10, parts: 5, value: 30, shared: true, mismatched: 3 }),
      expect.objectContaining({ op: 20, parts: 1, value: 84 }),
    ]);
  });
});

describe('fitting a machine time to the open ops', () => {
  const prep = span({ op: 10, minutes: 5 });
  const op1 = span({ op: 20, minutes: 20 });

  it('takes the op it is within 20% of', () => {
    expect(fitCycle([prep, op1], 21)).toEqual({ spans: [op1], mismatched: false });
    expect(fitCycle([prep, op1], 4.5)).toEqual({ spans: [prep], mismatched: false });
  });

  it('takes all of them together when one cycle runs each op', () => {
    expect(fitCycle([prep, op1], 25)).toEqual({ spans: [prep, op1], mismatched: false });
  });

  it('takes the closest when none fits, marked', () => {
    expect(fitCycle([prep, op1], 12)).toEqual({ spans: [op1], mismatched: true });
    expect(fitCycle([prep], 30)).toEqual({ spans: [prep], mismatched: true });
  });

  it('gives them to all with no time to go by', () => {
    expect(fitCycle([prep, op1], null)).toEqual({ spans: [prep, op1], mismatched: false });
  });

  it('gives them to all when none fits but an op with no minutes could be the one', () => {
    const unknown = span({ op: 30, minutes: null });
    expect(fitCycle([prep, unknown], 12)).toEqual({ spans: [prep, unknown], mismatched: false });
    expect(fitCycle([prep, unknown], 5)).toEqual({ spans: [prep], mismatched: false });
  });
});
