/**
 * Counts the parts each machine runs in a day, starting over at midnight local time (`TZ`).
 *
 * A machine's own part counter runs on for months and can be reset or typed over at the control, so
 * only its increases are counted. Machines without a counter have their parts worked out elsewhere
 * and added one at a time.
 *
 * Each part counted with a known machine time adds it to `timedMs`, so the machine time a part can
 * be told for any stretch of the day and compared with the routing.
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
  const { unconfirmed: _, timed: _timed, timedMs: _timedMs, ...rest } = parts;
  return { ...rest, day, count: 0 };
}

/** Adds parts to the count, with their machine time when it is known. */
function addParts(today: PartsToday, parts: number, msPerPart: number | undefined): PartsToday {
  const next = { ...today, count: today.count + parts };
  if (!parts || msPerPart === undefined || !(msPerPart > 0)) return next;
  return {
    ...next,
    timed: (today.timed ?? 0) + parts,
    timedMs: Math.round((today.timedMs ?? 0) + parts * msPerPart),
  };
}

/**
 * Adds what the machine's own counter has gone up by since it was last read, each part taking
 * `msPerPart` of machine time if it is known.
 */
export function countReading(
  parts: PartsToday | undefined,
  counter: number,
  now: number,
  msPerPart?: number,
): PartsToday {
  const today = rollDay(parts ?? { day: localDay(now), count: 0 }, now);
  const { unreadSince, ...next } = today;
  const ran = today.counter === undefined ? 0 : counter - today.counter;
  // Parts ran out of reach since an earlier day may not be today's.
  const fromToday = unreadSince === undefined || unreadSince === today.day;
  const counted = fromToday && ran > 0 && ran <= MAX_PARTS_PER_READING ? ran : 0;

  if (ran === 0 && unreadSince === undefined && today.counter === counter) return today;
  return addParts({ ...next, counter }, counted, msPerPart);
}

/**
 * Adds a part worked out from the machine's runs, which took `ms` of machine time. One that may be
 * setup is kept apart.
 */
export function countDerived(
  parts: PartsToday | undefined,
  production: boolean,
  now: number,
  ms?: number,
): PartsToday {
  const today = rollDay(parts ?? { day: localDay(now), count: 0 }, now);
  return production
    ? addParts({ ...today, derived: true }, 1, ms)
    : { ...today, derived: true, unconfirmed: (today.unconfirmed ?? 0) + 1 };
}

/** Notes that the counter can't be read from now on. */
export function markUnread(parts: PartsToday, now: number): PartsToday {
  if (parts.counter === undefined || parts.unreadSince !== undefined) return parts;
  return { ...parts, unreadSince: localDay(now) };
}
