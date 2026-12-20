import { DateTime } from 'luxon';

// The status app's parts ran rows, totaled for get_parts_ran. Kept apart from the tool so it
// can be tested without a database.

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** What one op of one job ran on a machine in a day, as the status app counts it. */
export interface JobPartsRan {
  job: number;
  part: string;
  op: number | null;
  operation: string;
  /** What the machine counted for the op. */
  counts: number;
  /** The parts those counts stand for (a 2-up fixture makes 2 a count). */
  parts: number;
  value: number;
  /** The op's routing minutes a part, or null when it has none. */
  minutes: number | null;
  /** Null when the part has no price or cycle time, or the op isn't on its routing any more. */
  unitValue: number | null;
  /** Counted while another task was open on the machine too, so each count went to both. */
  shared: boolean;
  /** Parts whose machine time fit no open op, so were valued at the closest. */
  mismatched: number;
  mismatchedMs: number;
}

/** One machine's parts on one day, from the status app's `/stats/parts-ran`. */
export interface PartsRanRow {
  day: string;
  /** The machine's id. */
  id: string;
  /** The machine's name and department when it last counted a part that day. */
  name: string;
  department: string;
  count: number;
  value: number;
  /** Parts counted with no job task open on the machine, so with no value. */
  unmatched: number;
  jobs: JobPartsRan[];
}

export type PartsRanGroup = 'machine' | 'department' | 'day' | 'job';

interface Tally {
  parts: number;
  value: number;
  unmatchedParts: number;
  mismatchedParts: number;
}

const emptyTally = (): Tally => ({ parts: 0, value: 0, unmatchedParts: 0, mismatchedParts: 0 });

function addTally(tally: Tally, add: Tally) {
  tally.parts += add.parts;
  tally.value += add.value;
  tally.unmatchedParts += add.unmatchedParts;
  tally.mismatchedParts += add.mismatchedParts;
}

const cents = (dollars: number) => Math.round(dollars * 100) / 100;

function roundTally({ parts, value, unmatchedParts, mismatchedParts }: Tally): Tally {
  return { parts, value: cents(value), unmatchedParts, mismatchedParts };
}

/** Dollars a part over the parts that were valued, or null when none were. */
function valuePerPart(tally: Tally): number | null {
  const valued = tally.parts - tally.unmatchedParts;
  return valued > 0 ? cents(tally.value / valued) : null;
}

/**
 * Totals the status app's rows of parts ran, grouped as asked. With a job number, only that job's
 * parts count, so nothing is unmatched.
 */
export function summarizePartsRan(
  rows: readonly PartsRanRow[],
  options: {
    groupBy: PartsRanGroup;
    /** Each machine's name and department now, by id; a machine not here keeps the row's. */
    machines?: ReadonlyMap<string, { name: string; department: string }>;
    jobNumber?: number;
  },
) {
  const machineOf = (row: PartsRanRow) => {
    const machine = options.machines?.get(row.id);
    return {
      name: machine?.name || row.name || row.id,
      department: machine?.department.trim() || row.department || 'Unassigned',
    };
  };

  // Each row as the parts that count: all of them, or only the job's.
  const counted = rows
    .map((row) => {
      if (options.jobNumber === undefined) {
        const jobs = row.jobs;
        const tally: Tally = {
          parts: row.count,
          value: row.value,
          unmatchedParts: row.unmatched,
          mismatchedParts: jobs.reduce((sum, job) => sum + job.mismatched, 0),
        };
        return { row, jobs, tally };
      }
      const jobs = row.jobs.filter((job) => job.job === options.jobNumber);
      const tally: Tally = {
        parts: jobs.reduce((sum, job) => sum + job.parts, 0),
        value: jobs.reduce((sum, job) => sum + job.value, 0),
        unmatchedParts: 0,
        mismatchedParts: jobs.reduce((sum, job) => sum + job.mismatched, 0),
      };
      return { row, jobs, tally };
    })
    .filter(({ tally }) => tally.parts > 0);

  const totals = emptyTally();
  for (const { tally } of counted) addTally(totals, tally);
  const summary = {
    ...roundTally(totals),
    valuePerPart: valuePerPart(totals),
    machines: new Set(counted.map(({ row }) => row.id)).size,
    days: new Set(counted.map(({ row }) => row.day)).size,
  };

  const byValue = <T extends Tally>(left: T, right: T) =>
    right.value - left.value || right.parts - left.parts;

  if (options.groupBy === 'machine') {
    const groups = new Map<
      string,
      Tally & { machine: string; department: string; byDay: Map<string, Tally> }
    >();
    for (const { row, tally } of counted) {
      const { name, department } = machineOf(row);
      let group = groups.get(row.id);
      if (!group) {
        group = { machine: name, department, ...emptyTally(), byDay: new Map() };
        groups.set(row.id, group);
      }
      addTally(group, tally);
      const day = group.byDay.get(row.day) ?? emptyTally();
      addTally(day, tally);
      group.byDay.set(row.day, day);
    }
    const machines = [...groups.values()].sort(byValue).map(({ byDay, ...group }) => {
      const days = [...byDay.entries()];
      const [bestDay] = [...days].sort(([, left], [, right]) => byValue(left, right));
      return {
        machine: group.machine,
        department: group.department,
        ...roundTally(group),
        valuePerPart: valuePerPart(group),
        daysRunning: days.length,
        averageValuePerDay: days.length ? cents(group.value / days.length) : null,
        averagePartsPerDay: days.length ? Math.round(group.parts / days.length) : null,
        bestDay: bestDay
          ? { day: bestDay[0], parts: bestDay[1].parts, value: cents(bestDay[1].value) }
          : null,
      };
    });
    return { totals: summary, rows: machines };
  }

  if (options.groupBy === 'department') {
    const groups = new Map<string, Tally & { department: string; machines: Set<string> }>();
    for (const { row, tally } of counted) {
      const { department } = machineOf(row);
      let group = groups.get(department);
      if (!group) {
        group = { department, ...emptyTally(), machines: new Set() };
        groups.set(department, group);
      }
      addTally(group, tally);
      group.machines.add(row.id);
    }
    const departments = [...groups.values()].sort(byValue).map(({ machines, ...group }) => ({
      department: group.department,
      machines: machines.size,
      ...roundTally(group),
      valuePerPart: valuePerPart(group),
    }));
    return { totals: summary, rows: departments };
  }

  if (options.groupBy === 'day') {
    const groups = new Map<string, Tally & { machines: Set<string> }>();
    for (const { row, tally } of counted) {
      let group = groups.get(row.day);
      if (!group) {
        group = { ...emptyTally(), machines: new Set() };
        groups.set(row.day, group);
      }
      addTally(group, tally);
      group.machines.add(row.id);
    }
    const days = [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([day, { machines, ...group }]) => ({
        day,
        weekday: DateTime.fromISO(day).toFormat('ccc'),
        machines: machines.size,
        ...roundTally(group),
      }));
    return { totals: summary, rows: days };
  }

  // By job and op, across machines and days.
  const groups = new Map<
    string,
    {
      jobNumber: number;
      part: string;
      op: number | null;
      operation: string;
      counts: number;
      parts: number;
      value: number;
      mismatchedParts: number;
      unitValue: number | null;
      routingMinutesPerPart: number | null;
      sharedCounts: boolean;
      machines: Set<string>;
      days: Set<string>;
    }
  >();
  for (const { row, jobs } of counted) {
    const { name } = machineOf(row);
    for (const job of jobs) {
      const key = `${job.job} ${job.op ?? ''} ${job.operation}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          jobNumber: job.job,
          part: job.part,
          op: job.op,
          operation: job.operation,
          counts: 0,
          parts: 0,
          value: 0,
          mismatchedParts: 0,
          unitValue: null,
          routingMinutesPerPart: null,
          sharedCounts: false,
          machines: new Set(),
          days: new Set(),
        };
        groups.set(key, group);
      }
      group.counts += job.counts;
      group.parts += job.parts;
      group.value += job.value;
      group.mismatchedParts += job.mismatched;
      group.unitValue = job.unitValue ?? group.unitValue;
      group.routingMinutesPerPart = job.minutes ?? group.routingMinutesPerPart;
      group.sharedCounts ||= job.shared;
      group.machines.add(name);
      group.days.add(row.day);
    }
  }
  const jobRows = [...groups.values()]
    .sort(
      (left, right) =>
        right.value - left.value ||
        right.parts - left.parts ||
        left.jobNumber - right.jobNumber ||
        (left.op ?? 0) - (right.op ?? 0),
    )
    .map(({ machines, days, ...group }) => ({
      ...group,
      value: cents(group.value),
      unitValue: group.unitValue === null ? null : cents(group.unitValue),
      routingMinutesPerPart:
        group.routingMinutesPerPart === null ? null : cents(group.routingMinutesPerPart),
      machines: [...machines].sort(collator.compare),
      days: days.size,
    }));
  return { totals: summary, rows: jobRows };
}
