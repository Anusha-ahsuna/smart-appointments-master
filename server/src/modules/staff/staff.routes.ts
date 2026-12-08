import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { config } from '../../config';
import { pool, withTransaction } from '../../db/pool';
import { AppError } from '../../errors';
import { asyncHandler } from '../../middleware/async';
import { requireAuth, requireRole } from '../../middleware/auth';
import { pageParams, pageResult, parse } from '../../middleware/validate';
import { paginationSchema } from '../../schemas';
import { transitionAppointment } from '../appointments/booking';
import {
  appointmentColumns,
  appointmentFrom,
  loadWindows,
  mapAppointment,
  OCCUPYING_STATUSES,
} from '../appointments/schedule';
import { generateSlots, type AvailabilityWindow } from '../appointments/slots';

export const staffRouter = Router();

const guard = [
  (req: Parameters<typeof requireAuth>[0], res: Parameters<typeof requireAuth>[1], next: Parameters<typeof requireAuth>[2]) => {
    requireAuth(req, res, next).catch(next);
  },
  requireRole('staff'),
];

staffRouter.get(
  '/me/availability',
  ...guard,
  asyncHandler(async (req, res) => {
    const windows = await loadWindows(pool, req.user!.id);
    res.json({ windows });
  }),
);

const windowsSchema = z.object({
  windows: z
    .array(
      z.object({
        weekday: z.number().int().min(1).max(7),
        startTime: z.string().regex(/^\d{2}:\d{2}$/),
        endTime: z.string().regex(/^\d{2}:\d{2}$/),
      }),
    )
    .max(28),
});

staffRouter.put(
  '/me/availability',
  ...guard,
  asyncHandler(async (req, res) => {
    const body = parse(windowsSchema, req.body);
    assertWindows(body.windows);
    await withTransaction(async (client) => {
      await client.query('DELETE FROM staff_availability WHERE staff_id = $1', [req.user!.id]);
      for (const window of body.windows) {
        await client.query(
          `INSERT INTO staff_availability (staff_id, weekday, start_time, end_time)
           VALUES ($1, $2, $3, $4)`,
          [req.user!.id, window.weekday, window.startTime, window.endTime],
        );
      }
    });
    res.json({ windows: body.windows });
  }),
);

staffRouter.get(
  '/me/appointments',
  ...guard,
  asyncHandler(async (req, res) => {
    const query = parse(
      paginationSchema.extend({
        status: z.enum(['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show']).optional(),
      }),
      req.query,
    );
    const { page, limit, offset } = pageParams(query);
    const params: unknown[] = [req.user!.id];
    let statusSql = '';
    if (query.status) {
      params.push(query.status);
      statusSql = ` AND a.status = $${params.length}`;
    }
    const total = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM appointments a WHERE a.staff_id = $1${statusSql}`,
      params,
    );
    params.push(limit, offset);
    const rows = await pool.query(
      `SELECT ${appointmentColumns} ${appointmentFrom}
       WHERE a.staff_id = $1${statusSql}
       ORDER BY a.starts_at ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    res.json(pageResult(rows.rows.map(mapAppointment), page, limit, total.rows[0].count));
  }),
);

staffRouter.post(
  '/appointments/:id/accept',
  ...guard,
  asyncHandler(async (req, res) => {
    const appointment = await transitionAppointment({
      appointmentId: idParam(req.params.id),
      actor: req.user!,
      from: ['pending'],
      to: 'confirmed',
      staffOnly: true,
    });
    res.json({ appointment });
  }),
);

staffRouter.post(
  '/appointments/:id/reject',
  ...guard,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.body ?? {});
    const appointment = await transitionAppointment({
      appointmentId: idParam(req.params.id),
      actor: req.user!,
      from: ['pending'],
      to: 'rejected',
      reason: body.reason,
      staffOnly: true,
    });
    res.json({ appointment });
  }),
);

staffRouter.post(
  '/appointments/:id/complete',
  ...guard,
  asyncHandler(async (req, res) => {
    const appointment = await transitionAppointment({
      appointmentId: idParam(req.params.id),
      actor: req.user!,
      from: ['confirmed'],
      to: 'completed',
      staffOnly: true,
    });
    res.json({ appointment });
  }),
);

staffRouter.post(
  '/appointments/:id/no-show',
  ...guard,
  asyncHandler(async (req, res) => {
    const appointment = await transitionAppointment({
      appointmentId: idParam(req.params.id),
      actor: req.user!,
      from: ['confirmed'],
      to: 'no_show',
      staffOnly: true,
    });
    res.json({ appointment });
  }),
);

staffRouter.post(
  '/appointments/:id/cancel',
  ...guard,
  asyncHandler(async (req, res) => {
    const body = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.body ?? {});
    const appointment = await transitionAppointment({
      appointmentId: idParam(req.params.id),
      actor: req.user!,
      from: ['pending', 'confirmed'],
      to: 'cancelled',
      reason: body.reason,
      staffOnly: true,
    });
    res.json({ appointment });
  }),
);

staffRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(z.object({ serviceId: z.string().uuid().optional() }), req.query);
    const params: unknown[] = [];
    let serviceSql = '';
    if (query.serviceId) {
      params.push(query.serviceId);
      serviceSql = `AND EXISTS (
        SELECT 1 FROM staff_services ss
        WHERE ss.staff_id = u.id AND ss.service_id = $1
      )`;
    }
    const rows = await pool.query<{ id: string; first_name: string; last_name: string }>(
      `SELECT u.id, u.first_name, u.last_name
       FROM users u
       WHERE u.role = 'staff' AND u.is_active
       ${serviceSql}
       ORDER BY u.first_name, u.last_name`,
      params,
    );
    const staff = [];
    for (const row of rows.rows) {
      const services = await pool.query<{ id: string; name: string }>(
        `SELECT s.id, s.name
         FROM services s
         JOIN staff_services ss ON ss.service_id = s.id
         WHERE ss.staff_id = $1 AND s.is_active
         ORDER BY s.name`,
        [row.id],
      );
      staff.push({
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        services: services.rows,
      });
    }
    res.json({ staff });
  }),
);

staffRouter.get(
  '/:id/slots',
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const query = parse(
      z.object({
        serviceId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }),
      req.query,
    );
    const service = await pool.query<{ duration_minutes: number }>(
      `SELECT s.duration_minutes
       FROM services s
       JOIN staff_services ss ON ss.service_id = s.id AND ss.staff_id = $1
       JOIN users u ON u.id = $1 AND u.role = 'staff' AND u.is_active
       WHERE s.id = $2 AND s.is_active`,
      [params.id, query.serviceId],
    );
    if (!service.rowCount) throw new AppError(404, 'NOT_FOUND', 'That staff member does not offer this service');

    const day = DateTime.fromISO(query.date, { zone: config.timezone });
    if (!day.isValid) throw new AppError(400, 'VALIDATION', 'That date is not valid');
    const windows = await loadWindows(pool, params.id);
    const busy = await pool.query<{ starts_at: Date; ends_at: Date }>(
      `SELECT starts_at, ends_at
       FROM appointments
       WHERE staff_id = $1
         AND status = ANY($2::appointment_status[])
         AND starts_at < $4
         AND ends_at > $3`,
      [params.id, OCCUPYING_STATUSES, day.startOf('day').toJSDate(), day.endOf('day').toJSDate()],
    );
    const slots = generateSlots({
      date: query.date,
      timeZone: config.timezone,
      durationMinutes: service.rows[0].duration_minutes,
      windows,
      busy: busy.rows.map((row) => ({ startsAt: new Date(row.starts_at), endsAt: new Date(row.ends_at) })),
      now: new Date(),
    });
    res.json({ slots, timezone: config.timezone });
  }),
);

staffRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const result = await pool.query<{ id: string; first_name: string; last_name: string }>(
      `SELECT id, first_name, last_name FROM users WHERE id = $1 AND role = 'staff' AND is_active`,
      [params.id],
    );
    if (!result.rowCount) throw new AppError(404, 'NOT_FOUND', 'Staff member not found');
    const services = await pool.query<{ id: string; name: string }>(
      `SELECT s.id, s.name
       FROM services s
       JOIN staff_services ss ON ss.service_id = s.id
       WHERE ss.staff_id = $1 AND s.is_active
       ORDER BY s.name`,
      [params.id],
    );
    res.json({
      staff: {
        id: result.rows[0].id,
        firstName: result.rows[0].first_name,
        lastName: result.rows[0].last_name,
        services: services.rows,
      },
    });
  }),
);

function idParam(value: string | string[]): string {
  const id = Array.isArray(value) ? value[0] : value;
  const parsed = z.string().uuid().safeParse(id);
  if (!parsed.success) throw new AppError(400, 'VALIDATION', 'Some fields are invalid');
  return parsed.data;
}

function assertWindows(windows: AvailabilityWindow[]): void {
  for (const window of windows) {
    if (window.endTime <= window.startTime) {
      throw new AppError(400, 'VALIDATION', 'End time must be after start time');
    }
  }
  const byDay = new Map<number, AvailabilityWindow[]>();
  for (const window of windows) {
    const list = byDay.get(window.weekday) ?? [];
    list.push(window);
    byDay.set(window.weekday, list);
  }
  for (const list of byDay.values()) {
    const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let index = 1; index < sorted.length; index += 1) {
      if (sorted[index].startTime < sorted[index - 1].endTime) {
        throw new AppError(400, 'VALIDATION', 'Availability windows overlap');
      }
    }
  }
}
