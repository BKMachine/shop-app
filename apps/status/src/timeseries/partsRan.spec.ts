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

import JobService from '../database/lib/job/job_service.js';
import { queryRows } from './influx.js';
import { getPartsRan, InvalidDaysError, partsRanPoint } from './partsRan.js';

const MACHINE = { id: 'id-1', name: 'DL1', department: 'Lathe' };
// Local time, as the tests run with the shop's TZ.
const NOON = new Date(2026, 11, 16, 12);

const mockQueryRows = queryRows as jest.Mock;
const mockTaskSpans = JobService.taskSpansBetween as jest.Mock;

/** Answers the day totals query and the query for what each 15 minutes ran. */
function influxAnswers(totals: object[], changes: object[]) {
  mockQueryRows.mockImplementation(async (query: unknown) =>
    String(query).includes('difference()') ? changes : totals,
  );
}

describe('parts ran in InfluxDB', () => {
  it("records the day's count, tagged with the machine", () => {
    const text = partsRanPoint(MACHINE, { day: '2026-12-16', count: 42 }, NOON)?.toLineProtocol();

    expect(text).toMatch(/^parts_made,/);
    expect(text).toContain('id=id-1');
    expect(text).toContain('name=DL1');
    expect(text).toContain('department=Lathe');
    expect(text).toContain('count=42i');
    expect(text).toContain('timed=0i');
  });

  it('records the machine time of the parts it is known for', () => {
    const parts = { day: '2026-12-16', count: 42, timed: 40, timedMs: 1200000.4 };
    const text = partsRanPoint(MACHINE, parts, NOON)?.toLineProtocol();
    expect(text).toContain('timed=40i');
    expect(text).toContain('timedMs=1200000i');
  });

  it('leaves out a count still waiting to start over for the new day', () => {
    expect(partsRanPoint(MACHINE, { day: '2026-12-15', count: 42 }, NOON)).toBeUndefined();
  });

  it('leaves out a machine with no count', () => {
    expect(partsRanPoint(MACHINE, undefined, NOON)).toBeUndefined();
  });

  it('files a machine with no department as unassigned', () => {
    const point = partsRanPoint(
      { ...MACHINE, department: ' ' },
      { day: '2026-12-16', count: 1 },
      NOON,
    );
    expect(point?.toLineProtocol()).toContain('department=Unassigned');
  });
});

describe('reading parts ran', () => {
  beforeEach(() => {
    mockQueryRows.mockReset().mockResolvedValue([]);
    mockTaskSpans.mockReset().mockResolvedValue([]);
  });

  const DAY_TOTAL = {
    _time: new Date(2026, 11, 15).toISOString(),
    _value: 37,
    id: 'id-1',
    name: 'DL1',
    department: 'Lathe',
  };

  it('gives each row its local day, all of it unmatched with no task open', async () => {
    influxAnswers([DAY_TOTAL], []);

    await expect(getPartsRan('2026-12-15', '2026-12-16')).resolves.toEqual([
      {
        day: '2026-12-15',
        id: 'id-1',
        name: 'DL1',
        department: 'Lathe',
        count: 37,
        value: 0,
        unmatched: 37,
        jobs: [],
      },
    ]);
  });

  it('values the parts ran while a task was open, leaving the rest unmatched', async () => {
    const quarter = (hour: number, parts: number) => ({
      _time: new Date(2026, 11, 15, hour).toISOString(),
      _value: parts,
      id: 'id-1',
      _field: 'count',
    });
    influxAnswers([DAY_TOTAL], [quarter(9, 10), quarter(14, 20)]);
    mockTaskSpans.mockResolvedValue([
      {
        machineId: 'id-1',
        from: new Date(2026, 11, 15, 8).valueOf(),
        to: new Date(2026, 11, 15, 12).valueOf(),
        job: 169,
        part: 'HUB',
        op: 30,
        operation: 'OP1 K60',
        minutes: 51.6458,
        partsPerCount: 1,
        unitValue: 103.2916,
      },
    ]);

    const [row] = await getPartsRan('2026-12-15', '2026-12-15');

    expect(row).toMatchObject({ count: 37, value: 1032.92, unmatched: 27 });
    expect(row?.jobs).toEqual([
      expect.objectContaining({ job: 169, op: 30, parts: 10, value: 1032.92, shared: false }),
    ]);
  });

  it("goes by each window's machine time a part to pick the op that ran", async () => {
    const time = new Date(2026, 11, 15, 9).toISOString();
    const field = (name: string, value: number) => ({
      _time: time,
      _value: value,
      id: 'id-1',
      _field: name,
    });
    influxAnswers(
      [{ ...DAY_TOTAL, _value: 3 }],
      [field('count', 3), field('timed', 3), field('timedMs', 3 * 20 * 60000)],
    );
    const open = {
      machineId: 'id-1',
      from: 0,
      to: Number.POSITIVE_INFINITY,
      job: 169,
      part: 'HUB',
    };
    mockTaskSpans.mockResolvedValue([
      { ...open, op: 10, operation: 'Stock Prep', minutes: 5, partsPerCount: 1, unitValue: 10 },
      { ...open, op: 20, operation: 'OP1', minutes: 20, partsPerCount: 1, unitValue: 40 },
    ]);

    const [row] = await getPartsRan('2026-12-15', '2026-12-15');

    expect(row).toMatchObject({ count: 3, value: 120, unmatched: 0 });
    expect(row?.jobs).toEqual([expect.objectContaining({ op: 20, parts: 3, shared: false })]);
  });

  it('works out what ran from how the count went up, a drop being a new day', async () => {
    await getPartsRan('2026-12-15', '2026-12-15');

    const query = mockQueryRows.mock.calls
      .map(([q]) => String(q))
      .find((q) => q.includes('difference()'));
    expect(query).toContain('if r._value < 0 then r.count else r._value');
    expect(query).toContain('every: 15m');
    expect(query).toContain('["count","timed","timedMs"]');
    expect(query).toContain('group(columns: ["id", "_field"])');
  });

  it('reads from the first midnight to the one after the last day, by local day', async () => {
    await getPartsRan('2026-12-01', '2026-12-16');

    const query = String(mockQueryRows.mock.calls[0][0]);
    expect(query).toContain(new Date(2026, 11, 1).toISOString());
    expect(query).toContain(new Date(2026, 11, 17).toISOString());
    expect(query).toContain('every: 1d');
    expect(query).toContain('timezone.location');
    expect(query).toContain('group(columns: ["id"])');
  });

  it.each([
    ['2026-12-16', '2026-12-15'],
    ['2026-12-1', '2026-12-16'],
    ['2026-02-30', '2026-03-01'],
    ['2025-01-01', '2026-12-16'],
  ])('refuses %s to %s without querying', async (from, to) => {
    await expect(getPartsRan(from, to)).rejects.toThrow(InvalidDaysError);
    expect(mockQueryRows).not.toHaveBeenCalled();
  });

  it('allows a year', async () => {
    await expect(getPartsRan('2025-12-17', '2026-12-16')).resolves.toEqual([]);
  });
});
