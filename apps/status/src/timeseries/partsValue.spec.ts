import { Types } from 'mongoose';
import type { JobDoc } from '../database/lib/job/job_model.js';
import type { PartDoc } from '../database/lib/part/part_model.js';
import {
  type CountedParts,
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
    part: 'HUB',
    op: 10,
    operation: 'Stock Prep',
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
      expect.objectContaining({ from: 0, to: HOUR, job: 169, op: 20, unitValue: 84 }),
      expect.objectContaining({ from: 2 * HOUR, to: Number.POSITIVE_INFINITY }),
    ]);
  });
});

describe('valuing counted parts', () => {
  const counted = (at: number, parts = 4, machineId = 'm1'): CountedParts => ({
    machineId,
    at,
    parts,
  });

  it('gives parts to the task open on their machine at the time', () => {
    const entry = counted(HOUR);
    const result = valueCountedParts([entry], [span({ to: 2 * HOUR })]);

    expect(result.get(entry)).toEqual({
      parts: 4,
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

  it('gives each count to every task open at once, as one cycle running each op', () => {
    const entry = counted(HOUR, 2);
    const spans = [span({}), span({ op: 40, operation: 'OP2', unitValue: 46 })];

    const valued = valueCountedParts([entry], spans).get(entry);

    expect(valued?.value).toBe(104);
    expect(valued?.parts).toBe(2);
    expect(valued?.jobs.every((job) => job.shared)).toBe(true);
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
    const base = { job: 169, part: 'HUB', operation: 'OP1', unitValue: 6 };
    const merged = mergeJobParts(
      [{ ...base, op: 10, parts: 2, value: 12, shared: false }],
      [
        { ...base, op: 10, parts: 3, value: 18, shared: true },
        { ...base, op: 20, parts: 1, value: 84, shared: false },
      ],
    );

    expect(merged).toEqual([
      expect.objectContaining({ op: 10, parts: 5, value: 30, shared: true }),
      expect.objectContaining({ op: 20, parts: 1, value: 84 }),
    ]);
  });
});
