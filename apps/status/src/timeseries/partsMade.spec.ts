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
import { getPartsMade, InvalidDaysError, partsMadePoint } from './partsMade.js';

const MACHINE = { id: 'id-1', name: 'DL1', department: 'Lathe' };
// Local time, as the tests run with the shop's TZ.
const NOON = new Date(2026, 11, 16, 12);

const mockQueryRows = queryRows as jest.Mock;
const mockTaskSpans = JobService.taskSpansBetween as jest.Mock;

/** Answers the day totals query and the query for what each 15 minutes made. */
function influxAnswers(totals: object[], changes: object[]) {
  mockQueryRows.mockImplementation(async (query: unknown) =>
    String(query).includes('difference()') ? changes : totals,
  );
}

describe('parts made in InfluxDB', () => {
  it("records the day's count, tagged with the machine", () => {
    const text = partsMadePoint(MACHINE, { day: '2026-12-16', count: 42 }, NOON)?.toLineProtocol();

    expect(text).toMatch(/^parts_made,/);
    expect(text).toContain('id=id-1');
    expect(text).toContain('name=DL1');
    expect(text).toContain('department=Lathe');
    expect(text).toContain('count=42i');
  });

  it('leaves out a count still waiting to start over for the new day', () => {
    expect(partsMadePoint(MACHINE, { day: '2026-12-15', count: 42 }, NOON)).toBeUndefined();
  });

  it('leaves out a machine with no count', () => {
    expect(partsMadePoint(MACHINE, undefined, NOON)).toBeUndefined();
  });

  it('files a machine with no department as unassigned', () => {
    const point = partsMadePoint(
      { ...MACHINE, department: ' ' },
      { day: '2026-12-16', count: 1 },
      NOON,
    );
    expect(point?.toLineProtocol()).toContain('department=Unassigned');
  });
});

describe('reading parts made', () => {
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

    await expect(getPartsMade('2026-12-15', '2026-12-16')).resolves.toEqual([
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

  it('values the parts made while a task was open, leaving the rest unmatched', async () => {
    const quarter = (hour: number, parts: number) => ({
      _time: new Date(2026, 11, 15, hour).toISOString(),
      _value: parts,
      id: 'id-1',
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
        unitValue: 103.2916,
      },
    ]);

    const [row] = await getPartsMade('2026-12-15', '2026-12-15');

    expect(row).toMatchObject({ count: 37, value: 1032.92, unmatched: 27 });
    expect(row?.jobs).toEqual([
      expect.objectContaining({ job: 169, op: 30, parts: 10, value: 1032.92, shared: false }),
    ]);
  });

  it('works out what was made from how the count went up, a drop being a new day', async () => {
    await getPartsMade('2026-12-15', '2026-12-15');

    const query = mockQueryRows.mock.calls
      .map(([q]) => String(q))
      .find((q) => q.includes('difference()'));
    expect(query).toContain('if r._value < 0 then r.count else r._value');
    expect(query).toContain('every: 15m');
  });

  it('reads from the first midnight to the one after the last day, by local day', async () => {
    await getPartsMade('2026-12-01', '2026-12-16');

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
    await expect(getPartsMade(from, to)).rejects.toThrow(InvalidDaysError);
    expect(mockQueryRows).not.toHaveBeenCalled();
  });

  it('allows a year', async () => {
    await expect(getPartsMade('2025-12-17', '2026-12-16')).resolves.toEqual([]);
  });
});
