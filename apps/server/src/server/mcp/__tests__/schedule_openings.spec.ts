import {
  countWorkdays,
  findMachineOpenings,
  finishDay,
  firstWorkday,
} from '../schedule_openings.js';

// 2026-12-14 is a Monday.
const weekdays = { workdays: [1, 2, 3, 4, 5] };

describe('firstWorkday', () => {
  it('keeps a working day and moves a weekend day to Monday', () => {
    expect(firstWorkday('2026-12-14', weekdays)).toBe('2026-12-14');
    expect(firstWorkday('2026-12-19', weekdays)).toBe('2026-12-21');
    expect(firstWorkday('2026-12-20', weekdays)).toBe('2026-12-21');
  });

  it('counts every day when no working days are set', () => {
    expect(firstWorkday('2026-12-19', { workdays: [] })).toBe('2026-12-19');
  });
});

describe('countWorkdays', () => {
  it('counts working days up to, not including, the end', () => {
    expect(countWorkdays('2026-12-14', '2026-12-21', weekdays)).toBe(5);
    expect(countWorkdays('2026-12-18', '2026-12-22', weekdays)).toBe(2);
    expect(countWorkdays('2026-12-14', '2026-12-14', weekdays)).toBe(0);
  });
});

describe('finishDay', () => {
  it('runs over the weekend', () => {
    expect(finishDay('2026-12-17', 3, weekdays)).toBe('2026-12-21');
    expect(finishDay('2026-12-14', 1, weekdays)).toBe('2026-12-14');
  });
});

describe('findMachineOpenings', () => {
  it('is free from the start day with nothing booked', () => {
    expect(findMachineOpenings([], '2026-12-14', weekdays)).toEqual({
      openings: [{ start: '2026-12-14', lastDay: null, workingDays: null }],
      freeFrom: '2026-12-14',
    });
  });

  it('finds the gap between bookings, then the time after the last', () => {
    const bookings = [
      // Mon-Tue
      { start: '2026-12-14', days: 2 },
      // Next Monday through Wednesday
      { start: '2026-12-21', days: 3 },
    ];
    expect(findMachineOpenings(bookings, '2026-12-14', weekdays)).toEqual({
      openings: [
        { start: '2026-12-16', lastDay: '2026-12-18', workingDays: 3 },
        { start: '2026-12-24', lastDay: null, workingDays: null },
      ],
      freeFrom: '2026-12-24',
    });
  });

  it('leaves out gaps shorter than asked for, and weekend-only gaps', () => {
    const bookings = [
      { start: '2026-12-14', days: 5 },
      // Only the weekend between these two.
      { start: '2026-12-21', days: 2 },
      // A one-day gap on Wednesday 23rd.
      { start: '2026-12-24', days: 1 },
    ];
    expect(findMachineOpenings(bookings, '2026-12-14', weekdays).openings).toEqual([
      { start: '2026-12-23', lastDay: '2026-12-23', workingDays: 1 },
      { start: '2026-12-25', lastDay: null, workingDays: null },
    ]);
    expect(findMachineOpenings(bookings, '2026-12-14', weekdays, 2).openings).toEqual([
      { start: '2026-12-25', lastDay: null, workingDays: null },
    ]);
  });

  it('starts inside a booking that began before the start day', () => {
    const bookings = [{ start: '2026-12-10', days: 6 }];
    expect(findMachineOpenings(bookings, '2026-12-14', weekdays).freeFrom).toBe('2026-12-16');
  });

  it('moves an opening that starts on a weekend to Monday', () => {
    const bookings = [{ start: '2026-12-14', days: 5 }];
    expect(findMachineOpenings(bookings, '2026-12-14', weekdays).freeFrom).toBe('2026-12-21');
  });
});
