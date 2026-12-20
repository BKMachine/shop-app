import { type JobPartsRan, type PartsRanRow, summarizePartsRan } from '../parts_ran_summary.js';

function job(fields: Partial<JobPartsRan> & Pick<JobPartsRan, 'job' | 'parts' | 'value'>) {
  return {
    part: 'P-1',
    op: 10,
    operation: 'Mill',
    counts: fields.parts,
    minutes: 5,
    unitValue: fields.parts ? fields.value / fields.parts : null,
    shared: false,
    mismatched: 0,
    mismatchedMs: 0,
    ...fields,
  };
}

// Two machines over two days (2026-12-14 is a Monday). M2 counted 5 parts with no task open.
const rows: PartsRanRow[] = [
  {
    day: '2026-12-14',
    id: 'm1',
    name: 'DT1 old name',
    department: 'DTs',
    count: 10,
    value: 100,
    unmatched: 0,
    jobs: [job({ job: 1001, parts: 10, value: 100 })],
  },
  {
    day: '2026-12-15',
    id: 'm1',
    name: 'DT1',
    department: 'DTs',
    count: 20,
    value: 250,
    unmatched: 0,
    jobs: [
      job({ job: 1001, parts: 15, value: 150, mismatched: 2 }),
      job({ job: 1002, part: 'P-2', parts: 5, value: 100, minutes: 12 }),
    ],
  },
  {
    day: '2026-12-15',
    id: 'm2',
    name: 'Robo 1',
    department: 'Robodrill',
    count: 25,
    value: 60,
    unmatched: 5,
    jobs: [job({ job: 1001, parts: 20, value: 60 })],
  },
];

const machines = new Map([
  ['m1', { name: 'DT1', department: 'DTs' }],
  ['m2', { name: 'Robo 1', department: 'Robodrill' }],
]);

describe('summarizePartsRan', () => {
  it('totals every part, and the value a part over the valued ones', () => {
    const { totals } = summarizePartsRan(rows, { groupBy: 'machine', machines });
    expect(totals).toEqual({
      parts: 55,
      value: 410,
      unmatchedParts: 5,
      mismatchedParts: 2,
      valuePerPart: 8.2,
      machines: 2,
      days: 2,
    });
  });

  it('gives each machine its days running, average and best day, by value', () => {
    const { rows: byMachine } = summarizePartsRan(rows, { groupBy: 'machine', machines });
    expect(byMachine.map((row) => ('machine' in row ? row.machine : null))).toEqual([
      'DT1',
      'Robo 1',
    ]);
    expect(byMachine[0]).toMatchObject({
      department: 'DTs',
      parts: 30,
      value: 350,
      daysRunning: 2,
      averageValuePerDay: 175,
      averagePartsPerDay: 15,
      bestDay: { day: '2026-12-15', parts: 20, value: 250 },
    });
    expect(byMachine[1]).toMatchObject({ unmatchedParts: 5, valuePerPart: 3 });
  });

  it('puts a machine under its department now, not the one it counted under', () => {
    const moved = new Map([...machines, ['m2', { name: 'Robo 1', department: 'DTs' }]]);
    const { rows: byDepartment } = summarizePartsRan(rows, {
      groupBy: 'department',
      machines: moved,
    });
    expect(byDepartment).toEqual([
      expect.objectContaining({ department: 'DTs', machines: 2, parts: 55, value: 410 }),
    ]);
  });

  it('lists days oldest first, with the weekday', () => {
    const { rows: byDay } = summarizePartsRan(rows, { groupBy: 'day', machines });
    expect(byDay).toEqual([
      expect.objectContaining({ day: '2026-12-14', weekday: 'Mon', machines: 1, parts: 10 }),
      expect.objectContaining({ day: '2026-12-15', weekday: 'Tue', machines: 2, parts: 45 }),
    ]);
  });

  it('adds up each op of each job across machines and days', () => {
    const { rows: byJob } = summarizePartsRan(rows, { groupBy: 'job', machines });
    expect(byJob).toEqual([
      expect.objectContaining({
        jobNumber: 1001,
        parts: 45,
        value: 310,
        mismatchedParts: 2,
        machines: ['DT1', 'Robo 1'],
        days: 2,
      }),
      expect.objectContaining({ jobNumber: 1002, parts: 5, value: 100, routingMinutesPerPart: 12 }),
    ]);
  });

  it('counts only the job asked for, with nothing unmatched', () => {
    const { totals, rows: byMachine } = summarizePartsRan(rows, {
      groupBy: 'machine',
      machines,
      jobNumber: 1002,
    });
    expect(totals).toMatchObject({ parts: 5, value: 100, unmatchedParts: 0, machines: 1 });
    expect(byMachine).toEqual([expect.objectContaining({ machine: 'DT1', daysRunning: 1 })]);
  });
});
