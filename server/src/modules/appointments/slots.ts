import { DateTime } from 'luxon';

export interface AvailabilityWindow {
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface BusyRange {
  startsAt: Date;
  endsAt: Date;
}

export interface Slot {
  startsAt: string;
  endsAt: string;
}

export function rangesOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && startB < endA;
}

/**
 * Builds bookable slots for one clinic-local date.
 * Windows are clock times in `timeZone`. Returned instants are UTC ISO strings.
 * Slots tile the window by the service duration, so neighbouring slots touch
 * but do not overlap: [9:00, 10:00) and [10:00, 11:00).
 */
export function generateSlots(options: {
  date: string;
  timeZone: string;
  durationMinutes: number;
  windows: AvailabilityWindow[];
  busy: BusyRange[];
  now: Date;
}): Slot[] {
  const day = DateTime.fromISO(options.date, { zone: options.timeZone });
  if (!day.isValid || options.durationMinutes <= 0) return [];

  const nowMs = options.now.getTime();
  const slots: Slot[] = [];

  for (const window of options.windows) {
    if (window.weekday !== day.weekday) continue;
    const startParts = parseClock(window.startTime);
    const endParts = parseClock(window.endTime);
    if (!startParts || !endParts) continue;

    let cursor = day.set({
      hour: startParts.hour,
      minute: startParts.minute,
      second: 0,
      millisecond: 0,
    });
    const windowEnd = day.set({
      hour: endParts.hour,
      minute: endParts.minute,
      second: 0,
      millisecond: 0,
    });

    while (cursor.isValid && windowEnd.isValid) {
      const slotEnd = cursor.plus({ minutes: options.durationMinutes });
      if (slotEnd.toMillis() > windowEnd.toMillis()) break;

      const startMs = cursor.toMillis();
      const endMs = slotEnd.toMillis();
      const blocked = options.busy.some((range) =>
        rangesOverlap(startMs, endMs, range.startsAt.getTime(), range.endsAt.getTime()),
      );
      if (startMs > nowMs && !blocked) {
        const startsAt = cursor.toUTC().toISO();
        const endsAt = slotEnd.toUTC().toISO();
        if (startsAt && endsAt) slots.push({ startsAt, endsAt });
      }
      cursor = slotEnd;
    }
  }

  slots.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return slots;
}

function parseClock(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}
