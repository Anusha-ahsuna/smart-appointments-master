import { Router } from 'express';
import { DateTime } from 'luxon';
import { z } from 'zod';
import { config } from '../../config';
import { pool, withTransaction } from '../../db/pool';
import { AppError, isPgError } from '../../errors';
import { asyncHandler } from '../../middleware/async';
import { requireAuth, requireRole, toAuthUser, type UserRole } from '../../middleware/auth';
import { pageParams, pageResult, parse } from '../../middleware/validate';
import { blankToNull, paginationSchema, passwordSchema } from '../../schemas';
import { hashPassword } from '../auth/password';
import { transitionAppointment } from '../appointments/booking';
import {
  type AppointmentStatus,
  appointmentColumns,
  appointmentFrom,
  mapAppointment,
} from '../appointments/schedule';

export const adminRouter = Router();

adminRouter.use((req, res, next) => {
  requireAuth(req, res, next).catch(next);
}, requireRole('admin'));

const statuses = ['pending', 'confirmed', 'rejected', 'cancelled', 'completed', 'no_show'] as const;

adminRouter.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const now = DateTime.now().setZone(config.timezone);
    const totals = await pool.query<{
      today: number;
      pending: number;
      upcoming_confirmed: number;
      cancelled_this_week: number;
      revenue_cents_this_month: string;
    }>(
      `SELECT
         COUNT(*) FILTER (WHERE a.starts_at >= $1 AND a.starts_at <= $2)::int AS today,
         COUNT(*) FILTER (WHERE a.status = 'pending')::int AS pending,
         COUNT(*) FILTER (WHERE a.status = 'confirmed' AND a.starts_at >= $3)::int AS upcoming_confirmed,
         COUNT(*) FILTER (WHERE a.status = 'cancelled' AND a.updated_at >= $4)::int AS cancelled_this_week,
         COALESCE(SUM(s.price_cents) FILTER (WHERE a.status = 'completed' AND a.starts_at >= $5), 0)::bigint AS revenue_cents_this_month
       FROM appointments a
       JOIN services s ON s.id = a.service_id`,
      [
        now.startOf('day').toJSDate(),
        now.endOf('day').toJSDate(),
        new Date(),
        now.startOf('week').toJSDate(),
        now.startOf('month').toJSDate(),
      ],
    );
    const byStatus = await pool.query<{ status: AppointmentStatus; count: number }>(
      `SELECT status, COUNT(*)::int AS count FROM appointments GROUP BY status ORDER BY status`,
    );
    const row = totals.rows[0];
    res.json({
      today: row.today,
      pending: row.pending,
      upcomingConfirmed: row.upcoming_confirmed,
      cancelledThisWeek: row.cancelled_this_week,
      revenueCentsThisMonth: Number(row.revenue_cents_this_month),
      byStatus: byStatus.rows,
      timezone: config.timezone,
      currency: config.currency,
    });
  }),
);

adminRouter.get(
  '/appointments',
  asyncHandler(async (req, res) => {
    const query = parse(
      paginationSchema.extend({
        status: z.enum(statuses).optional(),
        staffId: z.string().uuid().optional(),
        q: z.string().trim().max(100).optional(),
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
      }),
      req.query,
    );
    const clauses: string[] = [];
    const params: unknown[] = [];
    const add = (sql: string, value: unknown) => {
      params.push(value);
      clauses.push(sql.replace('?', `$${params.length}`));
    };
    if (query.status) add('a.status = ?', query.status);
    if (query.staffId) add('a.staff_id = ?', query.staffId);
    if (query.from) add('a.starts_at >= ?', new Date(query.from));
    if (query.to) add('a.starts_at <= ?', new Date(query.to));
    if (query.q) {
      params.push(`%${query.q.replace(/[%_]/g, '')}%`);
      const ref = `$${params.length}`;
      clauses.push(
        `(c.email ILIKE ${ref} OR c.first_name ILIKE ${ref} OR c.last_name ILIKE ${ref} OR st.first_name ILIKE ${ref} OR st.last_name ILIKE ${ref} OR s.name ILIKE ${ref})`,
      );
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { page, limit, offset } = pageParams(query);
    const total = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count ${appointmentFrom} ${where}`,
      params,
    );
    const rows = await pool.query(
      `SELECT ${appointmentColumns} ${appointmentFrom}
       ${where}
       ORDER BY a.starts_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    res.json(pageResult(rows.rows.map(mapAppointment), page, limit, total.rows[0].count));
  }),
);

adminRouter.patch(
  '/appointments/:id/status',
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(
      z.object({
        status: z.enum(statuses),
        reason: z.string().trim().max(500).optional(),
      }),
      req.body,
    );
    const appointment = await transitionAppointment({
      appointmentId: params.id,
      actor: req.user!,
      from: [...statuses],
      to: body.status,
      reason: body.reason,
    });
    res.json({ appointment });
  }),
);

const createUserSchema = z.object({
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['customer', 'staff', 'admin']),
  serviceIds: z.array(z.string().uuid()).optional(),
});

adminRouter.post(
  '/users',
  asyncHandler(async (req, res) => {
    const body = parse(createUserSchema, req.body);
    if (body.role === 'staff' && !body.serviceIds?.length) {
      throw new AppError(400, 'VALIDATION', 'Assign at least one service to a staff member');
    }
    const passwordHash = await hashPassword(body.password);
    try {
      const user = await withTransaction(async (client) => {
        const inserted = await client.query(
          `INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, email, first_name, last_name, phone, role, is_active`,
          [body.email.toLowerCase(), passwordHash, body.firstName, body.lastName, blankToNull(body.phone), body.role],
        );
        if (body.role === 'staff') {
          await replaceServices(client, inserted.rows[0].id, body.serviceIds ?? []);
        }
        return toAuthUser(inserted.rows[0]);
      });
      res.status(201).json({ user });
    } catch (error) {
      if (isPgError(error) && error.code === '23505') {
        throw new AppError(409, 'EMAIL_TAKEN', 'An account with that email already exists');
      }
      if (isPgError(error) && error.code === '23503') {
        throw new AppError(400, 'VALIDATION', 'One of the services does not exist');
      }
      throw error;
    }
  }),
);

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const query = parse(
      paginationSchema.extend({
        role: z.enum(['customer', 'staff', 'admin']).optional(),
        q: z.string().trim().max(100).optional(),
      }),
      req.query,
    );
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (query.role) {
      params.push(query.role);
      clauses.push(`role = $${params.length}`);
    }
    if (query.q) {
      params.push(`%${query.q.replace(/[%_]/g, '')}%`);
      const ref = `$${params.length}`;
      clauses.push(`(email ILIKE ${ref} OR first_name ILIKE ${ref} OR last_name ILIKE ${ref})`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const { page, limit, offset } = pageParams(query);
    const total = await pool.query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM users ${where}`, params);
    const rows = await pool.query(
      `SELECT id, email, first_name, last_name, phone, role, is_active
       FROM users
       ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    const users = [];
    for (const row of rows.rows) {
      const services =
        row.role === 'staff'
          ? await pool.query<{ id: string }>(`SELECT service_id AS id FROM staff_services WHERE staff_id = $1`, [row.id])
          : { rows: [] as { id: string }[] };
      users.push({ ...toAuthUser(row), serviceIds: services.rows.map((service) => service.id) });
    }
    res.json(pageResult(users, page, limit, total.rows[0].count));
  }),
);

adminRouter.patch(
  '/users/:id',
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(
      z.object({
        firstName: z.string().trim().min(1).max(80).optional(),
        lastName: z.string().trim().min(1).max(80).optional(),
        phone: z.string().trim().max(30).optional(),
        role: z.enum(['customer', 'staff', 'admin']).optional(),
        isActive: z.boolean().optional(),
        serviceIds: z.array(z.string().uuid()).optional(),
      }),
      req.body,
    );

    if (params.id === req.user!.id && (body.role !== undefined || body.isActive === false)) {
      throw new AppError(409, 'LAST_ADMIN', 'You cannot change your own access');
    }

    try {
      const user = await withTransaction(async (client) => {
        const current = await client.query<{ role: UserRole; is_active: boolean }>(
          `SELECT role, is_active FROM users WHERE id = $1 FOR UPDATE`,
          [params.id],
        );
        if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'User not found');
        const nextRole = body.role ?? current.rows[0].role;
        const nextActive = body.isActive ?? current.rows[0].is_active;
        const losesAdmin =
          current.rows[0].role === 'admin' && current.rows[0].is_active && (nextRole !== 'admin' || !nextActive);
        if (losesAdmin) {
          const others = await client.query<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM users WHERE role = 'admin' AND is_active AND id <> $1`,
            [params.id],
          );
          if (others.rows[0].count === 0) {
            throw new AppError(409, 'LAST_ADMIN', 'The practice needs at least one active admin');
          }
        }
        const becomingStaff = nextRole === 'staff' && current.rows[0].role !== 'staff';
        if (becomingStaff && !body.serviceIds?.length) {
          throw new AppError(400, 'VALIDATION', 'Assign at least one service to a staff member');
        }
        if (nextRole === 'staff' && body.serviceIds && body.serviceIds.length === 0) {
          throw new AppError(400, 'VALIDATION', 'Assign at least one service to a staff member');
        }

        const updated = await client.query(
          `UPDATE users
           SET first_name = COALESCE($2, first_name),
               last_name = COALESCE($3, last_name),
               phone = COALESCE($4, phone),
               role = $5,
               is_active = $6,
               updated_at = now()
           WHERE id = $1
           RETURNING id, email, first_name, last_name, phone, role, is_active`,
          [params.id, body.firstName ?? null, body.lastName ?? null, body.phone === undefined ? null : blankToNull(body.phone), nextRole, nextActive],
        );
        if (body.serviceIds && nextRole === 'staff') {
          await replaceServices(client, params.id, body.serviceIds);
        }
        if (!nextActive) {
          await client.query(
            `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
            [params.id],
          );
        }
        const services = await client.query<{ id: string }>(
          `SELECT service_id AS id FROM staff_services WHERE staff_id = $1`,
          [params.id],
        );
        return { ...toAuthUser(updated.rows[0]), serviceIds: services.rows.map((service) => service.id) };
      });
      res.json({ user });
    } catch (error) {
      if (isPgError(error) && error.code === '23503') {
        throw new AppError(400, 'VALIDATION', 'One of the services does not exist');
      }
      throw error;
    }
  }),
);

adminRouter.get(
  '/services',
  asyncHandler(async (_req, res) => {
    const rows = await pool.query(
      `SELECT id, name, description, duration_minutes, price_cents, is_active
       FROM services
       ORDER BY name`,
    );
    res.json({
      services: rows.rows.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        durationMinutes: row.duration_minutes,
        priceCents: row.price_cents,
        isActive: row.is_active,
      })),
    });
  }),
);

async function replaceServices(
  client: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  staffId: string,
  serviceIds: string[],
): Promise<void> {
  await client.query('DELETE FROM staff_services WHERE staff_id = $1', [staffId]);
  for (const serviceId of serviceIds) {
    await client.query('INSERT INTO staff_services (staff_id, service_id) VALUES ($1, $2)', [staffId, serviceId]);
  }
}
