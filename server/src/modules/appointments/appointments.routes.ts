import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { asyncHandler } from '../../middleware/async';
import { requireAuth, requireRole } from '../../middleware/auth';
import { pageParams, pageResult, parse } from '../../middleware/validate';
import { paginationSchema } from '../../schemas';
import { bookAppointment, cancelAppointment, rescheduleAppointment } from './booking';
import { appointmentColumns, appointmentFrom, mapAppointment } from './schedule';

export const appointmentsRouter = Router();

const authenticate = [
  (req: Parameters<typeof requireAuth>[0], res: Parameters<typeof requireAuth>[1], next: Parameters<typeof requireAuth>[2]) => {
    requireAuth(req, res, next).catch(next);
  },
  requireRole('customer'),
];

appointmentsRouter.post(
  '/',
  ...authenticate,
  asyncHandler(async (req, res) => {
    const body = parse(
      z.object({
        staffId: z.string().uuid(),
        serviceId: z.string().uuid(),
        startsAt: z.string().datetime(),
        notes: z.string().trim().max(500).optional(),
      }),
      req.body,
    );
    const appointment = await bookAppointment(req.user!.id, body);
    res.status(201).json({ appointment });
  }),
);

appointmentsRouter.get(
  '/me',
  ...authenticate,
  asyncHandler(async (req, res) => {
    const query = parse(paginationSchema, req.query);
    const { page, limit, offset } = pageParams(query);
    const total = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM appointments WHERE customer_id = $1`,
      [req.user!.id],
    );
    const rows = await pool.query(
      `SELECT ${appointmentColumns} ${appointmentFrom}
       WHERE a.customer_id = $1
       ORDER BY a.starts_at DESC
       LIMIT $2 OFFSET $3`,
      [req.user!.id, limit, offset],
    );
    res.json(pageResult(rows.rows.map(mapAppointment), page, limit, total.rows[0].count));
  }),
);

appointmentsRouter.post(
  '/:id/cancel',
  ...authenticate,
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.body ?? {});
    const appointment = await cancelAppointment(req.user!, params.id, body.reason);
    res.json({ appointment });
  }),
);

appointmentsRouter.post(
  '/:id/reschedule',
  ...authenticate,
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(z.object({ startsAt: z.string().datetime() }), req.body);
    const appointment = await rescheduleAppointment(req.user!.id, params.id, body.startsAt);
    res.json({ appointment });
  }),
);
