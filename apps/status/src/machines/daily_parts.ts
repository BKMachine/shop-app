/**
 * Counts the parts each machine makes in a day, starting over at midnight local time (`TZ`).
 *
 * A machine's own part counter runs on for months and can be reset or typed over at the control, so
 * only its increases are counted. Machines without a counter have their parts worked out elsewhere
 * and added one at a time.
 */

/**
 * A counter that jumps by more than this between readings was typed in at the control. Programs add
 * one part at a time, or a fixture's worth.
 */
const MAX_PARTS_PER_READING = 100;

/** The local date, as YYYY-MM-DD. */
export function localDay(now: number): string {
  const date = new Date(now);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Milliseconds until the next local midnight. Days with a clock change aren't 24 hours long. */
export function msUntilMidnight(now: number): number {
  const date = new Date(now);
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return next.valueOf() - now;
}

/** Starts the count over if the day has changed since, otherwise returns it as it is. */
export function rollDay(parts: PartsToday, now: number): PartsToday {
  const day = localDay(now);
  if (parts.day === day) return parts;
  const { unconfirmed: _, ...rest } = parts;
  return { ...rest, day, count: 0 };
}

/** Adds what the machine's own counter has gone up by since it was last read. */
export function countReading(
  parts: PartsToday | undefined,
  counter: number,
  now: number,
): PartsToday {
  const today = rollDay(parts ?? { day: localDay(now), count: 0 }, now);
  const { unreadSince, ...next } = today;
  const made = today.counter === undefined ? 0 : counter - today.counter;
  // Parts made out of reach since an earlier day may not be today's.
  const fromToday = unreadSince === undefined || unreadSince === today.day;
  const counted = fromToday && made > 0 && made <= MAX_PARTS_PER_READING ? made : 0;

  if (made === 0 && unreadSince === undefined && today.counter === counter) return today;
  return { ...next, counter, count: today.count + counted };
}

/** Adds a part worked out from the machine's runs. One that may be setup is kept apart. */
export function countDerived(
  parts: PartsToday | undefined,
  production: boolean,
  now: number,
): PartsToday {
  const today = rollDay(parts ?? { day: localDay(now), count: 0 }, now);
  return production
    ? { ...today, derived: true, count: today.count + 1 }
    : { ...today, derived: true, unconfirmed: (today.unconfirmed ?? 0) + 1 };
}

/** Notes that the counter can't be read from now on. */
export function markUnread(parts: PartsToday, now: number): PartsToday {
  if (parts.counter === undefined || parts.unreadSince !== undefined) return parts;
  return { ...parts, unreadSince: localDay(now) };
}
