import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/pool';
import { AppError } from '../../errors';
import { asyncHandler } from '../../middleware/async';
import { requireAuth, requireRole } from '../../middleware/auth';
import { pageParams, pageResult, parse } from '../../middleware/validate';
import { paginationSchema } from '../../schemas';

export const servicesRouter = Router();

const serviceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(''),
  durationMinutes: z.number().int().min(5).max(480),
  priceCents: z.number().int().min(0).max(1_000_000),
  isActive: z.boolean().optional(),
});

interface ServiceRow {
  id: string;
  name: string;
  description: string;
  duration_minutes: number;
  price_cents: number;
  is_active: boolean;
}

function mapService(row: ServiceRow) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    durationMinutes: row.duration_minutes,
    priceCents: row.price_cents,
    isActive: row.is_active,
  };
}

servicesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parse(paginationSchema, req.query);
    const { page, limit, offset } = pageParams(query);
    const total = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM services WHERE is_active = true`,
    );
    const rows = await pool.query<ServiceRow>(
      `SELECT id, name, description, duration_minutes, price_cents, is_active
       FROM services
       WHERE is_active = true
       ORDER BY name
       LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    res.json(pageResult(rows.rows.map(mapService), page, limit, total.rows[0].count));
  }),
);

servicesRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const result = await pool.query<ServiceRow>(
      `SELECT id, name, description, duration_minutes, price_cents, is_active FROM services WHERE id = $1`,
      [params.id],
    );
    if (!result.rowCount || !result.rows[0].is_active) {
      throw new AppError(404, 'NOT_FOUND', 'Service not found');
    }
    res.json({ service: mapService(result.rows[0]) });
  }),
);

servicesRouter.post(
  '/',
  (req, res, next) => {
    requireAuth(req, res, next).catch(next);
  },
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const body = parse(serviceSchema, req.body);
    try {
      const inserted = await pool.query<ServiceRow>(
        `INSERT INTO services (name, description, duration_minutes, price_cents, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, name, description, duration_minutes, price_cents, is_active`,
        [body.name, body.description, body.durationMinutes, body.priceCents, body.isActive ?? true],
      );
      res.status(201).json({ service: mapService(inserted.rows[0]) });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === '23505') {
        throw new AppError(409, 'NAME_TAKEN', 'A service with that name already exists');
      }
      throw error;
    }
  }),
);

servicesRouter.patch(
  '/:id',
  (req, res, next) => {
    requireAuth(req, res, next).catch(next);
  },
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const params = parse(z.object({ id: z.string().uuid() }), req.params);
    const body = parse(serviceSchema.partial(), req.body);
    const current = await pool.query<ServiceRow>(
      `SELECT id, name, description, duration_minutes, price_cents, is_active FROM services WHERE id = $1`,
      [params.id],
    );
    if (!current.rowCount) throw new AppError(404, 'NOT_FOUND', 'Service not found');
    const existing = current.rows[0];
    try {
      const updated = await pool.query<ServiceRow>(
        `UPDATE services
         SET name = $2,
             description = $3,
             duration_minutes = $4,
             price_cents = $5,
             is_active = $6,
             updated_at = now()
         WHERE id = $1
         RETURNING id, name, description, duration_minutes, price_cents, is_active`,
        [
          params.id,
          body.name ?? existing.name,
          body.description ?? existing.description,
          body.durationMinutes ?? existing.duration_minutes,
          body.priceCents ?? existing.price_cents,
          body.isActive ?? existing.is_active,
        ],
      );
      res.json({ service: mapService(updated.rows[0]) });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === '23505') {
        throw new AppError(409, 'NAME_TAKEN', 'A service with that name already exists');
      }
      throw error;
    }
  }),
);
