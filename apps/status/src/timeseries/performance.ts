import { flux, type ParameterizedQuery } from '@influxdata/influxdb-client';
import { bucket, queryRows } from './influx.js';

const MINUTE_MS = 1000 * 60;
const DEFAULT_RANGE_MS = MINUTE_MS * 60;
const DEFAULT_SEED_LOOKBACK_MS = MINUTE_MS * 60 * 24;
// The query reads every status point in its range, so the range can't be left open-ended.
const MAX_RANGE_MS = MINUTE_MS * 60 * 24 * 31;
// Every open status board asks for the same thing, so one answer serves them all for a while.
const CACHE_MS = MINUTE_MS;

/** The range asked for can't be used, which is the caller's mistake rather than a failure. */
export class InvalidRangeError extends Error {}

const cache = new Map<string, { expires: number; rows: Promise<DepartmentPerformanceRow[]> }>();

export interface DepartmentPerformanceRow {
  department: string;
  greenPercent: number;
}

export interface DepartmentPerformanceRange {
  from?: Date;
  to?: Date;
}

function toPercent(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }

  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}

/** Rounded down to the minute, so requests made close together ask for the same range. */
function toMinute(value: Date): Date {
  return new Date(Math.floor(value.getTime() / MINUTE_MS) * MINUTE_MS);
}

function resolveRange(range: DepartmentPerformanceRange): Required<DepartmentPerformanceRange> {
  const to = toMinute(range.to ?? new Date());
  const from = range.from ? toMinute(range.from) : new Date(to.getTime() - DEFAULT_RANGE_MS);

  if (from > to) {
    throw new InvalidRangeError('Invalid time range: "from" must be before "to"');
  }
  if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
    throw new InvalidRangeError('Invalid time range: it can be 31 days at most');
  }

  return { from, to };
}

function getSeedLookbackMs(): number {
  const configuredHours = Number(process.env.INFLUX_PERFORMANCE_SEED_LOOKBACK_HOURS);
  if (Number.isFinite(configuredHours) && configuredHours > 0) {
    return configuredHours * 1000 * 60 * 60;
  }

  return DEFAULT_SEED_LOOKBACK_MS;
}

/** Development doesn't write status points, so it reads production's unless told otherwise. */
function getInfluxReadTag(): string {
  return process.env.INFLUX_READ_TAG || 'prod';
}

/**
 * The share of each department's online time its machines ran green, as a Flux query. Each machine
 * is followed by its id, so renaming it keeps its history together. A state lasts until the
 * machine's next point, and the last one before the range is carried in from its start.
 */
function buildDepartmentPerformanceQuery(
  range: Required<DepartmentPerformanceRange>,
): ParameterizedQuery {
  const dev = getInfluxReadTag();
  const seedStart = new Date(range.from.getTime() - getSeedLookbackMs());
  // Points are written to the millisecond, so this takes in a point at exactly "to".
  const stop = new Date(range.to.getTime() + 1);

  return flux`import "contrib/tomhollingworth/events"

from_ = ${range.from}
to_ = ${range.to}

states = from(bucket: ${bucket})
  |> range(start: ${seedStart}, stop: ${stop})
  |> filter(fn: (r) => r._measurement == "status" and r._field == "state" and r.dev == ${dev})
  |> filter(fn: (r) => exists r.department and r.department != "")
  |> keep(columns: ["_time", "_value", "id", "department"])
  |> group(columns: ["id"])

prior = states
  |> filter(fn: (r) => r._time < from_)
  |> sort(columns: ["_time"])
  |> last()
  |> map(fn: (r) => ({r with _time: from_}))

inRange = states |> filter(fn: (r) => r._time >= from_)

union(tables: [prior, inRange])
  |> group(columns: ["id"])
  |> sort(columns: ["_time"])
  |> events.duration(unit: 1ms, columnName: "ms", stop: to_)
  |> map(fn: (r) => ({
      id: r.id,
      department: r.department,
      green: if r._value == "green" then float(v: r.ms) else 0.0,
      online: if r._value != "offline" then float(v: r.ms) else 0.0,
    }))
  |> group(columns: ["department", "id"])
  |> reduce(
      identity: {green: 0.0, online: 0.0},
      fn: (r, accumulator) => ({green: accumulator.green + r.green, online: accumulator.online + r.online}),
    )
  |> filter(fn: (r) => r.online > 0.0)
  |> map(fn: (r) => ({department: r.department, id: r.id, green_percent: 100.0 * r.green / r.online}))
  |> group(columns: ["department"])
  |> mean(column: "green_percent")
  |> group()
  |> sort(columns: ["department"])`;
}

export function getDepartmentPerformance(
  range: DepartmentPerformanceRange = {},
): Promise<DepartmentPerformanceRow[]> {
  const resolvedRange = resolveRange(range);
  const key = `${resolvedRange.from.getTime()}-${resolvedRange.to.getTime()}`;
  const now = Date.now();

  for (const [cachedKey, cached] of cache) {
    if (cached.expires <= now) cache.delete(cachedKey);
  }

  let entry = cache.get(key);
  if (!entry) {
    const rows = queryDepartmentPerformance(resolvedRange);
    // A failure is passed on to this caller, but the next one should try again.
    rows.catch(() => cache.delete(key));
    entry = { expires: now + CACHE_MS, rows };
    cache.set(key, entry);
  }
  return entry.rows;
}

async function queryDepartmentPerformance(
  range: Required<DepartmentPerformanceRange>,
): Promise<DepartmentPerformanceRow[]> {
  const rows = await queryRows(buildDepartmentPerformanceQuery(range));

  return rows.map((row) => ({
    department: typeof row.department === 'string' ? row.department : 'Unassigned',
    greenPercent: toPercent(row.green_percent),
  }));
}
