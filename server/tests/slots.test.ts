import { DateTime } from 'luxon';
import { generateSlots, rangesOverlap } from '../src/modules/appointments/slots';

describe('slot generation', () => {
  const timeZone = 'UTC';

  it('tiles a window by the service duration and stops at the window end', () => {
    const slots = generateSlots({
      date: '2026-12-21',
      timeZone,
      durationMinutes: 60,
      windows: [{ weekday: 1, startTime: '09:00', endTime: '12:00' }],
      busy: [],
      now: new Date('2026-12-01T00:00:00.000Z'),
    });

    expect(slots.map((slot) => slot.startsAt)).toEqual([
      '2026-12-21T09:00:00.000Z',
      '2026-12-21T10:00:00.000Z',
      '2026-12-21T11:00:00.000Z',
    ]);
    expect(rangesOverlap(0, 60, 60, 120)).toBe(false);
    expect(rangesOverlap(0, 90, 60, 120)).toBe(true);
  });

  it('hides slots that are busy or already in the past', () => {
    const slots = generateSlots({
      date: '2026-12-21',
      timeZone,
      durationMinutes: 30,
      windows: [{ weekday: 1, startTime: '09:00', endTime: '11:00' }],
      busy: [{ startsAt: new Date('2026-12-21T09:30:00.000Z'), endsAt: new Date('2026-12-21T10:00:00.000Z') }],
      now: new Date('2026-12-21T09:15:00.000Z'),
    });

    expect(slots.map((slot) => slot.startsAt)).toEqual(['2026-12-21T10:00:00.000Z', '2026-12-21T10:30:00.000Z']);
  });

  it('returns nothing for a weekday the staff member does not work', () => {
    const monday = DateTime.fromISO('2026-12-21', { zone: timeZone });
    expect(monday.weekday).toBe(1);
    const slots = generateSlots({
      date: '2026-12-21',
      timeZone,
      durationMinutes: 30,
      windows: [{ weekday: 2, startTime: '09:00', endTime: '12:00' }],
      busy: [],
      now: new Date('2026-12-01T00:00:00.000Z'),
    });
    expect(slots).toEqual([]);
  });
});
