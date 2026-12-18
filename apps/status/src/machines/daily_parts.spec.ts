import {
  countDerived,
  countReading,
  localDay,
  markUnread,
  msUntilMidnight,
} from './daily_parts.js';

const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).valueOf();

/** Takes the readings in order, each as [counter, time]. */
function read(readings: [number, number][], start?: PartsToday) {
  return readings.reduce<PartsToday | undefined>(
    (parts, [counter, now]) => countReading(parts, counter, now),
    start,
  );
}

describe('parts ran today', () => {
  it('starts from the first reading without counting what came before', () => {
    expect(read([[2321, at(10, 8)]])).toEqual({ day: '2026-12-10', count: 0, counter: 2321 });
  });

  it("counts what the machine's counter goes up by", () => {
    const parts = read([
      [2321, at(10, 8)],
      [2322, at(10, 9)],
      [2322, at(10, 9, 1)],
      [2326, at(10, 10)],
    ]);
    expect(parts?.count).toBe(5);
  });

  it('keeps the count when the counter is reset for a new job', () => {
    const parts = read([
      [2321, at(10, 8)],
      [2331, at(10, 9)],
      [0, at(10, 10)],
      [2, at(10, 11)],
    ]);
    expect(parts?.count).toBe(12);
  });

  it('does not count a number typed in at the control', () => {
    const parts = read([
      [10, at(10, 8)],
      [5000, at(10, 9)],
      [5001, at(10, 10)],
    ]);
    expect(parts?.count).toBe(1);
  });

  it('starts over at midnight and carries on from the same counter', () => {
    const parts = read([
      [100, at(10, 20)],
      [130, at(10, 23, 59)],
      [131, at(11, 0, 1)],
    ]);
    expect(parts).toMatchObject({ day: '2026-12-11', count: 1 });
  });

  it('counts parts ran while the machine was out of reach earlier the same day', () => {
    const before = read([
      [100, at(10, 8)],
      [101, at(10, 9)],
    ]) as PartsToday;
    const parts = read([[105, at(10, 12)]], markUnread(before, at(10, 9, 30)));
    expect(parts?.count).toBe(5);
    expect(parts?.unreadSince).toBeUndefined();
  });

  it('leaves out parts ran out of reach since an earlier day, as they may not be from today', () => {
    const before = read([[100, at(10, 17)]]) as PartsToday;
    const parts = read(
      [
        [140, at(11, 6)],
        [141, at(11, 7)],
      ],
      markUnread(before, at(10, 18)),
    );
    expect(parts?.count).toBe(1);
  });

  it('counts worked out production parts, and keeps possible setup apart', () => {
    let parts = countDerived(undefined, true, at(10, 8));
    parts = countDerived(parts, false, at(10, 9));
    parts = countDerived(parts, true, at(10, 10));
    expect(parts).toEqual({ day: '2026-12-10', count: 2, unconfirmed: 1, derived: true });
    expect(countDerived(parts, true, at(11, 1))).toEqual({
      day: '2026-12-11',
      count: 1,
      derived: true,
    });
  });

  it('adds up the machine time of the parts it is known for', () => {
    let parts = countReading(undefined, 10, at(10, 8));
    parts = countReading(parts, 12, at(10, 9));
    parts = countReading(parts, 18, at(10, 10), 5 * 60000);
    expect(parts).toMatchObject({ count: 8, timed: 6, timedMs: 30 * 60000 });
  });

  it('adds the time of a worked out production part, but not of possible setup', () => {
    let parts = countDerived(undefined, true, at(10, 8), 60000);
    parts = countDerived(parts, false, at(10, 9), 90000);
    expect(parts).toMatchObject({ count: 1, timed: 1, timedMs: 60000, unconfirmed: 1 });
  });

  it('starts the machine time over at midnight', () => {
    const parts = countReading(countReading(undefined, 1, at(10, 22)), 2, at(10, 23), 60000);
    expect(countReading(parts, 3, at(11, 1))).toEqual({ day: '2026-12-11', count: 1, counter: 3 });
  });
});

describe('local midnight', () => {
  it('uses the local date', () => {
    expect(localDay(at(5, 23, 59))).toBe('2026-12-05');
    expect(localDay(at(6, 0))).toBe('2026-12-06');
  });

  it('finds the next one', () => {
    expect(msUntilMidnight(at(10, 23, 30))).toBe(30 * 60 * 1000);
    expect(localDay(at(31, 12) + msUntilMidnight(at(31, 12)))).toBe('2027-01-01');
  });
});
