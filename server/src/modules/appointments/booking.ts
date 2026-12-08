import type { PoolClient } from 'pg';
import { pool, withTransaction } from '../../db/pool';
import { AppError, isPgError } from '../../errors';
import type { AuthUser } from '../../middleware/auth';
import {
  type AppointmentDto,
  type AppointmentStatus,
  appointmentColumns,
  appointmentFrom,
  assertGeometricSlot,
  lockStaff,
  mapAppointment,
  OCCUPYING_STATUSES,
} from './schedule';

interface IdRow {
  id: string;
}

async function loadAppointment(client: PoolClient | typeof pool, id: string): Promise<AppointmentDto> {
  const result = await client.query(`${`SELECT ${appointmentColumns} ${appointmentFrom}`} WHERE a.id = $1`, [id]);
  if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
  return mapAppointment(result.rows[0]);
}

export async function bookAppointment(
  customerId: string,
  input: { staffId: string; serviceId: string; startsAt: string; notes?: string },
): Promise<AppointmentDto> {
  try {
    const id = await withTransaction(async (client) => {
      // Lock the staff row first. Two bookings for the same person then queue
      // instead of both seeing an empty calendar and both inserting.
      await lockStaff(client, input.staffId);

      const staff = await client.query<{ is_active: boolean }>(
        `SELECT is_active FROM users WHERE id = $1 AND role = 'staff'`,
        [input.staffId],
      );
      if (!staff.rows[0]?.is_active) {
        throw new AppError(404, 'STAFF_NOT_FOUND', 'That staff member is not available');
      }

      const service = await client.query<{ duration_minutes: number; is_active: boolean }>(
        `SELECT s.duration_minutes, s.is_active
         FROM services s
         JOIN staff_services ss ON ss.service_id = s.id AND ss.staff_id = $1
         WHERE s.id = $2`,
        [input.staffId, input.serviceId],
      );
      if (!service.rowCount || !service.rows[0].is_active) {
        throw new AppError(404, 'SERVICE_NOT_FOUND', 'That service is not offered by this staff member');
      }

      const startsAt = new Date(input.startsAt);
      const endsAt = await assertGeometricSlot(client, {
        staffId: input.staffId,
        durationMinutes: service.rows[0].duration_minutes,
        startsAt,
      });

      const overlap = await client.query<IdRow>(
        `SELECT id
         FROM appointments
         WHERE staff_id = $1
           AND status = ANY($2::appointment_status[])
           AND starts_at < $4
           AND ends_at > $3
         FOR UPDATE`,
        [input.staffId, OCCUPYING_STATUSES, startsAt, endsAt],
      );
      if (overlap.rowCount) {
        throw new AppError(409, 'SLOT_TAKEN', 'That time was just booked. Pick another slot.');
      }

      const inserted = await client.query<IdRow>(
        `INSERT INTO appointments (customer_id, staff_id, service_id, starts_at, ends_at, notes)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id`,
        [customerId, input.staffId, input.serviceId, startsAt, endsAt, input.notes?.trim() ?? ''],
      );
      return inserted.rows[0].id;
    });
    return loadAppointment(pool, id);
  } catch (error) {
    if (isPgError(error) && error.code === '23P01') {
      throw new AppError(409, 'SLOT_TAKEN', 'That time was just booked. Pick another slot.');
    }
    throw error;
  }
}

export async function rescheduleAppointment(
  customerId: string,
  appointmentId: string,
  startsAtRaw: string,
): Promise<AppointmentDto> {
  try {
    await withTransaction(async (client) => {
      const peek = await client.query<{ staff_id: string }>(
        `SELECT staff_id FROM appointments WHERE id = $1`,
        [appointmentId],
      );
      if (!peek.rowCount) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
      await lockStaff(client, peek.rows[0].staff_id);

      const current = await client.query<{
        customer_id: string;
        staff_id: string;
        service_id: string;
        status: AppointmentStatus;
        duration_minutes: number;
      }>(
        `SELECT a.customer_id, a.staff_id, a.service_id, a.status, s.duration_minutes
         FROM appointments a
         JOIN services s ON s.id = a.service_id
         WHERE a.id = $1
         FOR UPDATE`,
        [appointmentId],
      );
      const row = current.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
      if (row.customer_id !== customerId) {
        throw new AppError(403, 'FORBIDDEN', 'You can only reschedule your own appointments');
      }
      if (row.status !== 'pending' && row.status !== 'confirmed') {
        throw new AppError(409, 'INVALID_STATUS', 'This appointment can no longer be rescheduled');
      }

      const startsAt = new Date(startsAtRaw);
      const endsAt = await assertGeometricSlot(client, {
        staffId: row.staff_id,
        durationMinutes: row.duration_minutes,
        startsAt,
      });
      await assertNoOverlap(client, row.staff_id, startsAt, endsAt, appointmentId);

      // The staff member confirms the new time, so the appointment returns to pending.
      await client.query(
        `UPDATE appointments
         SET starts_at = $2, ends_at = $3, status = 'pending', status_reason = '', updated_at = now()
         WHERE id = $1`,
        [appointmentId, startsAt, endsAt],
      );
    });
    return loadAppointment(pool, appointmentId);
  } catch (error) {
    if (isPgError(error) && error.code === '23P01') {
      throw new AppError(409, 'SLOT_TAKEN', 'That time was just booked. Pick another slot.');
    }
    throw error;
  }
}

export async function cancelAppointment(
  actor: AuthUser,
  appointmentId: string,
  reason?: string,
): Promise<AppointmentDto> {
  await withTransaction(async (client) => {
    const peek = await client.query<{ staff_id: string }>(
      `SELECT staff_id FROM appointments WHERE id = $1`,
      [appointmentId],
    );
    if (!peek.rowCount) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
    await lockStaff(client, peek.rows[0].staff_id);

    const current = await client.query<{
      customer_id: string;
      staff_id: string;
      status: AppointmentStatus;
    }>(`SELECT customer_id, staff_id, status FROM appointments WHERE id = $1 FOR UPDATE`, [appointmentId]);
    const row = current.rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');

    const allowed =
      actor.role === 'admin' ||
      (actor.role === 'staff' && actor.id === row.staff_id) ||
      (actor.role === 'customer' && actor.id === row.customer_id);
    if (!allowed) throw new AppError(403, 'FORBIDDEN', 'You cannot cancel this appointment');
    if (row.status !== 'pending' && row.status !== 'confirmed') {
      throw new AppError(409, 'INVALID_STATUS', 'This appointment can no longer be cancelled');
    }

    await client.query(
      `UPDATE appointments
       SET status = 'cancelled', status_reason = $2, updated_at = now()
       WHERE id = $1`,
      [appointmentId, reason?.trim() ?? ''],
    );
  });
  return loadAppointment(pool, appointmentId);
}

export async function transitionAppointment(
  input: {
    appointmentId: string;
    actor: AuthUser;
    from: AppointmentStatus[];
    to: AppointmentStatus;
    reason?: string;
    staffOnly?: boolean;
  },
): Promise<AppointmentDto> {
  try {
    await withTransaction(async (client) => {
      const peek = await client.query<{ staff_id: string }>(
        `SELECT staff_id FROM appointments WHERE id = $1`,
        [input.appointmentId],
      );
      if (!peek.rowCount) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
      await lockStaff(client, peek.rows[0].staff_id);

      const current = await client.query<{ staff_id: string; status: AppointmentStatus; starts_at: Date; ends_at: Date }>(
        `SELECT staff_id, status, starts_at, ends_at FROM appointments WHERE id = $1 FOR UPDATE`,
        [input.appointmentId],
      );
      const row = current.rows[0];
      if (!row) throw new AppError(404, 'NOT_FOUND', 'Appointment not found');
      if (input.staffOnly && row.staff_id !== input.actor.id) {
        throw new AppError(403, 'FORBIDDEN', 'This appointment is assigned to someone else');
      }
      if (!input.from.includes(row.status)) {
        throw new AppError(409, 'INVALID_STATUS', `Cannot move a ${row.status} appointment to ${input.to}`);
      }
      if (OCCUPYING_STATUSES.includes(input.to as (typeof OCCUPYING_STATUSES)[number])) {
        await assertNoOverlap(client, row.staff_id, row.starts_at, row.ends_at, input.appointmentId);
      }
      await client.query(
        `UPDATE appointments
         SET status = $2, status_reason = $3, updated_at = now()
         WHERE id = $1`,
        [input.appointmentId, input.to, input.reason?.trim() ?? ''],
      );
    });
    return loadAppointment(pool, input.appointmentId);
  } catch (error) {
    if (isPgError(error) && error.code === '23P01') {
      throw new AppError(409, 'SLOT_TAKEN', 'That time is already occupied');
    }
    throw error;
  }
}

async function assertNoOverlap(
  client: PoolClient,
  staffId: string,
  startsAt: Date,
  endsAt: Date,
  exceptId: string,
): Promise<void> {
  const overlap = await client.query<IdRow>(
    `SELECT id
     FROM appointments
     WHERE staff_id = $1
       AND id <> $2
       AND status = ANY($3::appointment_status[])
       AND starts_at < $5
       AND ends_at > $4
     FOR UPDATE`,
    [staffId, exceptId, OCCUPYING_STATUSES, startsAt, endsAt],
  );
  if (overlap.rowCount) {
    throw new AppError(409, 'SLOT_TAKEN', 'That time was just booked. Pick another slot.');
  }
}
