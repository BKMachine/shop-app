import {
  addDays,
  diffDays,
  isScheduleWorkday,
  scheduleEnd,
  workingDaysToCalendarDays,
} from '@repo/utilities/schedule';

type Workdays = Pick<ScheduleSettings, 'workdays'>;

export interface ScheduleOpening {
  /** First free working day. */
  start: string;
  /** Last free working day before the next booking; null when the machine is free from then on. */
  lastDay: string | null;
  /** Free working days from `start` through `lastDay`; null when open-ended. */
  workingDays: number | null;
}

export interface MachineOpenings {
  /** Free stretches of at least the asked-for working days, earliest first. */
  openings: ScheduleOpening[];
  /** First working day after the machine's last booking. */
  freeFrom: string;
}

/** The first working day on or after `day`. */
export function firstWorkday(day: string, settings: Workdays): string {
  let key = day;
  // Every week has a working day when any are set, and with none set every day counts.
  for (let i = 0; i < 7 && !isScheduleWorkday(key, settings); i++) key = addDays(key, 1);
  return key;
}

/** Working days from `from` up to, not including, `to`. */
export function countWorkdays(from: string, to: string, settings: Workdays): number {
  let count = 0;
  for (let key = from; diffDays(key, to) > 0; key = addDays(key, 1)) {
    if (isScheduleWorkday(key, settings)) count += 1;
  }
  return count;
}

function lastWorkdayBefore(day: string, settings: Workdays): string {
  let key = addDays(day, -1);
  for (let i = 0; i < 7 && !isScheduleWorkday(key, settings); i++) key = addDays(key, -1);
  return key;
}

/** The last day of `workingDays` working days starting on `start`. */
export function finishDay(start: string, workingDays: number, settings: Workdays): string {
  return addDays(start, workingDaysToCalendarDays(start, workingDays, settings) - 1);
}

/**
 * The free stretches on one machine from `from` on, given its bookings (which never overlap).
 * A gap between bookings counts when it holds at least `minWorkingDays` working days; the time
 * after the last booking always counts and comes last.
 */
export function findMachineOpenings(
  bookings: readonly { start: string; days: number }[],
  from: string,
  settings: Workdays,
  minWorkingDays = 1,
): MachineOpenings {
  const sorted = [...bookings].sort((left, right) => left.start.localeCompare(right.start));
  const openings: ScheduleOpening[] = [];
  let cursor = from;

  for (const booking of sorted) {
    if (diffDays(cursor, booking.start) > 0) {
      const workingDays = countWorkdays(cursor, booking.start, settings);
      if (workingDays >= Math.max(1, minWorkingDays)) {
        openings.push({
          start: firstWorkday(cursor, settings),
          lastDay: lastWorkdayBefore(booking.start, settings),
          workingDays,
        });
      }
    }
    const end = scheduleEnd(booking);
    if (diffDays(cursor, end) > 0) cursor = end;
  }

  const freeFrom = firstWorkday(cursor, settings);
  openings.push({ start: freeFrom, lastDay: null, workingDays: null });
  return { openings, freeFrom };
}
