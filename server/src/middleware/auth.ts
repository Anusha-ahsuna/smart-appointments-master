import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { pool } from '../db/pool';
import { AppError } from '../errors';

export type UserRole = 'customer' | 'staff' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
}

interface UserRow {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role: UserRole;
  is_active: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    role: row.role,
    isActive: row.is_active,
  };
}

export function signAccessToken(userId: string): string {
  return jwt.sign({ sub: userId }, config.jwtAccessSecret, {
    expiresIn: config.accessTokenTtlSeconds,
  });
}

/**
 * The access token only proves who the caller is. Role and is_active are read
 * from the database so a demotion or deactivation takes effect immediately,
 * instead of waiting for the 15-minute token to expire.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHORIZED', 'Sign in required'));
    return;
  }

  try {
    const payload = jwt.verify(header.slice('Bearer '.length), config.jwtAccessSecret);
    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      next(new AppError(401, 'UNAUTHORIZED', 'Sign in required'));
      return;
    }

    const result = await pool.query<UserRow>(
      `SELECT id, email, first_name, last_name, phone, role, is_active
       FROM users
       WHERE id = $1`,
      [payload.sub],
    );
    const user = result.rows[0];
    if (!user || !user.is_active) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sign in required'));
      return;
    }
    req.user = toAuthUser(user);
    next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sign in required'));
      return;
    }
    next(error);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Sign in required'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have access to this'));
      return;
    }
    next();
  };
}
