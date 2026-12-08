import type { Pool, PoolClient } from 'pg';
import { DateTime } from 'luxon';
import { config } from '../../config';
import { AppError } from '../../errors';
import { generateSlots, type AvailabilityWindow } from './slots';

export const OCCUPYING_STATUSES = ['pending', 'confirmed', 'completed', 'no_show'] as const;
export type AppointmentStatus =
  | 'pending'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'completed'
  | 'no_show';

export interface AppointmentDto {
  id: string;
  customerId: string;
  staffId: string;
  serviceId: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  notes: string;
  statusReason: string;
  customerName: string;
  customerEmail: string;
  staffName: string;
  serviceName: string;
  durationMinutes: number;
  priceCents: number;
}

interface AppointmentRow {
  id: string;
  customer_id: string;
  staff_id: string;
  service_id: string;
  starts_at: Date;
  ends_at: Date;
  status: AppointmentStatus;
  notes: string;
  status_reason: string;
  customer_first_name: string;
  customer_last_name: string;
  customer_email: string;
  staff_first_name: string;
  staff_last_name: string;
  service_name: string;
  duration_minutes: number;
  price_cents: number;
}

export const appointmentFrom = `
  FROM appointments a
  JOIN users c ON c.id = a.customer_id
  JOIN users st ON st.id = a.staff_id
  JOIN services s ON s.id = a.service_id
`;

export const appointmentColumns = `
  a.id,
  a.customer_id,
  a.staff_id,
  a.service_id,
  a.starts_at,
  a.ends_at,
  a.status,
  a.notes,
  a.status_reason,
  c.first_name AS customer_first_name,
  c.last_name AS customer_last_name,
  c.email AS customer_email,
  st.first_name AS staff_first_name,
  st.last_name AS staff_last_name,
  s.name AS service_name,
  s.duration_minutes,
  s.price_cents
`;

export function mapAppointment(row: AppointmentRow): AppointmentDto {
  return {
    id: row.id,
    customerId: row.customer_id,
    staffId: row.staff_id,
    serviceId: row.service_id,
    startsAt: new Date(row.starts_at).toISOString(),
    endsAt: new Date(row.ends_at).toISOString(),
    status: row.status,
    notes: row.notes,
    statusReason: row.status_reason,
    customerName: `${row.customer_first_name} ${row.customer_last_name}`,
    customerEmail: row.customer_email,
    staffName: `${row.staff_first_name} ${row.staff_last_name}`,
    serviceName: row.service_name,
    durationMinutes: row.duration_minutes,
    priceCents: row.price_cents,
  };
}

export async function lockStaff(client: PoolClient, staffId: string): Promise<void> {
  const locked = await client.query(`SELECT id FROM users WHERE id = $1 AND role = 'staff' FOR UPDATE`, [staffId]);
  if (!locked.rowCount) {
    throw new AppError(404, 'STAFF_NOT_FOUND', 'That staff member is not available');
  }
}

export async function loadWindows(client: Pool | PoolClient, staffId: string): Promise<AvailabilityWindow[]> {
  const result = await client.query<{ weekday: number; start_time: string; end_time: string }>(
    `SELECT weekday, start_time::text, end_time::text
     FROM staff_availability
     WHERE staff_id = $1
     ORDER BY weekday, start_time`,
    [staffId],
  );
  return result.rows.map((row) => ({
    weekday: row.weekday,
    startTime: row.start_time.slice(0, 5),
    endTime: row.end_time.slice(0, 5),
  }));
}

/**
 * A requested instant is bookable only when it is one of the slots the same
 * generator would show with an empty calendar. Busy rows are checked separately
 * so a taken slot can be reported as a conflict (409) rather than a bad request.
 */
export async function assertGeometricSlot(
  client: PoolClient,
  input: { staffId: string; durationMinutes: number; startsAt: Date },
): Promise<Date> {
  const zoned = DateTime.fromJSDate(input.startsAt, { zone: config.timezone });
  if (!zoned.isValid) throw new AppError(400, 'SLOT_UNAVAILABLE', 'That time is not bookable');

  const horizon = DateTime.now().setZone(config.timezone).plus({ days: 60 }).endOf('day');
  if (zoned > horizon) throw new AppError(400, 'SLOT_UNAVAILABLE', 'Bookings open up to 60 days ahead');

  const date = zoned.toISODate();
  if (!date) throw new AppError(400, 'SLOT_UNAVAILABLE', 'That time is not bookable');

  const slots = generateSlots({
    date,
    timeZone: config.timezone,
    durationMinutes: input.durationMinutes,
    windows: await loadWindows(client, input.staffId),
    busy: [],
    now: new Date(),
  });
  const match = slots.find((slot) => new Date(slot.startsAt).getTime() === input.startsAt.getTime());
  if (!match) throw new AppError(400, 'SLOT_UNAVAILABLE', 'That time is not an open slot');
  return new Date(match.endsAt);
}
