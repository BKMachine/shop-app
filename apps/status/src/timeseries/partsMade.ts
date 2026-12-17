import { flux, type ParameterizedQuery, Point } from '@influxdata/influxdb-client';
import JobService from '../database/lib/job/job_service.js';
import { localDay } from '../machines/daily_parts.js';
import { machineEvents } from '../machines/events.js';
import machines from '../machines/index.js';
import { bucket, queryRows, writePoints } from './influx.js';
import {
  type CountedParts,
  type JobParts,
  mergeJobParts,
  valueCountedParts,
} from './partsValue.js';

/**
 * Keeps each machine's part count for the day in InfluxDB, so past days can be looked back on. The
 * count only goes up during a day, so a day's total is the most it reached.
 */
const MEASUREMENT = 'parts_made';
/** Written again now and then, so a failed write is made up for and a quiet day still shows. */
const REWRITE_INTERVAL_MS = 10 * 60 * 1000;
/** The days a request covers are read in one query, so they can't be left open-ended. */
const MAX_DAYS = 366;
/** Parts made are put with the task running at the time, to within this. */
const VALUE_WINDOW_MS = 15 * 60 * 1000;
/**
 * The count read before a range starts, so the first one in it can be told apart from the last
 * day's. It is rewritten every 10 minutes, so one is always this close.
 */
const LOOKBACK_MS = 60 * 60 * 1000;

let rewriteTimer: NodeJS.Timeout | undefined;

/** The range asked for can't be used, which is the caller's mistake rather than a failure. */
export class InvalidDaysError extends Error {}

interface MachineInfo {
  id: string;
  name: string;
  department: string;
}

export interface PartsMadeRow {
  /** The local date, as YYYY-MM-DD. */
  day: string;
  id: string;
  /** The machine's name and department when it last counted a part that day. */
  name: string;
  department: string;
  count: number;
  /** Dollars, from the tasks open as the parts were made. */
  value: number;
  /** Parts counted with no task open on the machine, so with no value. */
  unmatched: number;
  /** What each op of each job made, from the tasks open as the parts were made. */
  jobs: JobParts[];
}

/**
 * The day's count as a point, or nothing if the count is still the last day's and waiting to
 * start over: a point is filed under the day it is written on.
 */
export function partsMadePoint(
  machine: MachineInfo,
  parts: PartsToday | undefined,
  timestamp: Date,
): Point | undefined {
  if (!parts || parts.day !== localDay(timestamp.valueOf())) return undefined;
  return new Point(MEASUREMENT)
    .tag('dev', process.env.NODE_ENV !== 'production' ? 'dev' : 'prod')
    .tag('id', machine.id)
    .tag('name', machine.name)
    .tag('department', machine.department.trim() || 'Unassigned')
    .timestamp(timestamp)
    .intField('count', parts.count);
}

function machinePoint(id: string, timestamp: Date): Point | undefined {
  const machine = machines.get(id);
  if (!machine) return undefined;
  const { name, department } = machine.toJSON();
  return partsMadePoint({ id, name, department }, machine.getState().partsToday, timestamp);
}

function onChange({ id, changes }: { id: string; changes: Changes }): void {
  if (!('partsToday' in changes)) return;
  const point = machinePoint(id, new Date());
  if (point) writePoints([point]);
}

function writeAll(): void {
  const timestamp = new Date();
  const points = [...machines.keys()]
    .map((id) => machinePoint(id, timestamp))
    .filter((point) => point !== undefined);
  writePoints(points);
}

/** Starts writing the counts as they change. Only production writes them. */
export function startRecordingPartsMade(): void {
  machineEvents.on('change', onChange);
  writeAll();
  rewriteTimer = setInterval(writeAll, REWRITE_INTERVAL_MS);
}

export function stopRecordingPartsMade(): void {
  machineEvents.off('change', onChange);
  clearInterval(rewriteTimer);
}

/** Midnight at the start of a YYYY-MM-DD day, local time. */
function startOfDay(day: string, offsetDays = 0): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date + offsetDays);
}

function isDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  return localDay(startOfDay(day).valueOf()) === day;
}

/** Development doesn't write counts, so it reads production's unless told otherwise. */
function getInfluxReadTag(): string {
  return process.env.INFLUX_READ_TAG || 'prod';
}

function timeZone(): string {
  return process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * Each machine's most counted on each local day, as a Flux query. Machines are followed by id, so
 * renaming one keeps its history together.
 */
function buildPartsMadeQuery(start: Date, stop: Date): ParameterizedQuery {
  return flux`import "timezone"

from(bucket: ${bucket})
  |> range(start: ${start}, stop: ${stop})
  |> filter(fn: (r) => r._measurement == ${MEASUREMENT} and r._field == "count" and r.dev == ${getInfluxReadTag()})
  |> group(columns: ["id"])
  |> aggregateWindow(
      every: 1d,
      fn: max,
      createEmpty: false,
      timeSrc: "_start",
      location: timezone.location(name: ${timeZone()}),
    )
  |> filter(fn: (r) => r._value > 0)
  |> group()
  |> keep(columns: ["_time", "_value", "id", "name", "department"])`;
}

/**
 * The parts each machine made in each 15 minutes, as a Flux query. The count only goes up in a day,
 * so what it went up by is what was made; a drop is the count starting over, after which all of
 * it was made.
 */
function buildPartsMadeChangesQuery(start: Date, stop: Date): ParameterizedQuery {
  const lookback = new Date(start.valueOf() - LOOKBACK_MS);
  return flux`import "timezone"

from(bucket: ${bucket})
  |> range(start: ${lookback}, stop: ${stop})
  |> filter(fn: (r) => r._measurement == ${MEASUREMENT} and r._field == "count" and r.dev == ${getInfluxReadTag()})
  |> group(columns: ["id"])
  |> sort(columns: ["_time"])
  |> duplicate(column: "_value", as: "count")
  |> difference()
  |> map(fn: (r) => ({r with _value: if r._value < 0 then r.count else r._value}))
  |> filter(fn: (r) => r._time >= ${start} and r._value > 0)
  |> aggregateWindow(
      every: 15m,
      fn: sum,
      createEmpty: false,
      timeSrc: "_start",
      location: timezone.location(name: ${timeZone()}),
    )
  |> group()
  |> keep(columns: ["_time", "_value", "id"])`;
}

/** The parts each machine made on each day from `from` to `to`, both YYYY-MM-DD and included. */
export async function getPartsMade(from: string, to: string): Promise<PartsMadeRow[]> {
  if (!isDay(from) || !isDay(to)) throw new InvalidDaysError('Days are given as YYYY-MM-DD');
  if (from > to) throw new InvalidDaysError('"from" must not be after "to"');
  const start = startOfDay(from);
  const stop = startOfDay(to, 1);
  // Counted in days rather than hours, as a day with a clock change isn't 24 hours long.
  const days = Math.round((stop.valueOf() - start.valueOf()) / 86400000);
  if (days > MAX_DAYS) throw new InvalidDaysError(`The range can be ${MAX_DAYS} days at most`);

  const [totals, changes, spans] = await Promise.all([
    queryRows(buildPartsMadeQuery(start, stop)),
    queryRows(buildPartsMadeChangesQuery(start, stop)),
    JobService.taskSpansBetween(start, stop),
  ]);

  const rows = new Map<string, PartsMadeRow>();
  for (const row of totals) {
    const entry: PartsMadeRow = {
      day: localDay(Date.parse(String(row._time))),
      id: String(row.id),
      name: typeof row.name === 'string' ? row.name : '',
      department: typeof row.department === 'string' ? row.department : 'Unassigned',
      count: Number(row._value) || 0,
      value: 0,
      unmatched: 0,
      jobs: [],
    };
    rows.set(`${entry.day} ${entry.id}`, entry);
  }

  const counted: CountedParts[] = changes.map((row) => ({
    machineId: String(row.id),
    at: Date.parse(String(row._time)) + VALUE_WINDOW_MS / 2,
    parts: Number(row._value) || 0,
  }));
  const tasked = new Map<string, number>();
  for (const [entry, valued] of valueCountedParts(counted, spans)) {
    const row = rows.get(`${localDay(entry.at)} ${entry.machineId}`);
    if (!row) continue;
    row.value += valued.value;
    mergeJobParts(row.jobs, valued.jobs);
    tasked.set(`${row.day} ${row.id}`, (tasked.get(`${row.day} ${row.id}`) ?? 0) + valued.parts);
  }

  return [...rows.entries()].map(([key, row]) => ({
    ...row,
    value: toCents(row.value),
    // The day's count is what holds, as a change missed in between still shows in it.
    unmatched: Math.max(0, row.count - (tasked.get(key) ?? 0)),
    jobs: row.jobs.map((job) => ({ ...job, value: toCents(job.value) })),
  }));
}

function toCents(dollars: number): number {
  return Math.round(dollars * 100) / 100;
}
