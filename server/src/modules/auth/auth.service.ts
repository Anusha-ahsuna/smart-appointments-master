import type { CookieOptions, Response } from 'express';
import type { PoolClient } from 'pg';
import { config, REFRESH_COOKIE } from '../../config';
import { pool, withTransaction } from '../../db/pool';
import { AppError, isPgError } from '../../errors';
import { type AuthUser, signAccessToken, toAuthUser } from '../../middleware/auth';
import { hashPassword, verifyPassword } from './password';
import { hashToken, issueRefreshToken } from './tokens';

export interface Session {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

interface UserRow {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  role: AuthUser['role'];
  is_active: boolean;
  password_hash?: string;
}

const userColumns = `id, email, first_name, last_name, phone, role, is_active`;

export function refreshCookieOptions(): CookieOptions {
  const production = config.nodeEnv === 'production';
  return {
    httpOnly: true,
    // The Vite dev server proxies /api, so the cookie is first-party in development.
    // Vercel (frontend) and Render (API) are different sites, so production must
    // use SameSite=None and Secure or the browser will drop the cookie.
    sameSite: production ? 'none' : 'lax',
    secure: production,
    path: '/api/auth',
    maxAge: config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  };
}

export function sendSession(res: Response, session: Session, status = 200): void {
  res.cookie(REFRESH_COOKIE, session.refreshToken, refreshCookieOptions());
  res.status(status).json({ user: session.user, accessToken: session.accessToken });
}

export async function registerCustomer(input: {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
}): Promise<Session> {
  const passwordHash = await hashPassword(input.password);
  try {
    return await withTransaction(async (client) => {
      const inserted = await client.query<UserRow>(
        `INSERT INTO users (email, password_hash, first_name, last_name, phone, role)
         VALUES ($1, $2, $3, $4, $5, 'customer')
         RETURNING ${userColumns}`,
        [
          input.email.toLowerCase(),
          passwordHash,
          input.firstName,
          input.lastName,
          input.phone?.trim() ? input.phone.trim() : null,
        ],
      );
      return sessionFor(client, inserted.rows[0]);
    });
  } catch (error) {
    if (isPgError(error) && error.code === '23505') {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with that email already exists');
    }
    throw error;
  }
}

export async function login(email: string, password: string): Promise<Session> {
  const result = await pool.query<UserRow & { password_hash: string }>(
    `SELECT ${userColumns}, password_hash FROM users WHERE email = $1`,
    [email.toLowerCase()],
  );
  const row = result.rows[0];
  const valid = await verifyPassword(password, row?.password_hash ?? null);
  if (!row || !valid || !row.is_active) {
    throw new AppError(401, 'INVALID_LOGIN', 'Invalid email or password');
  }

  return withTransaction(async (client) => sessionFor(client, row));
}

export async function refresh(rawToken: string | undefined): Promise<Session> {
  if (!rawToken) throw new AppError(401, 'UNAUTHORIZED', 'Sign in required');

  let rejected = false;
  const session = await withTransaction(async (client) => {
    const found = await client.query<{
      id: string;
      user_id: string;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, user_id, expires_at, revoked_at
       FROM refresh_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [hashToken(rawToken)],
    );
    const token = found.rows[0];
    if (!token) {
      rejected = true;
      return null;
    }

    // A revoked token showing up again means an old token was stolen and reused.
    // Burn every live session for this user, including the replacement we already issued.
    if (token.revoked_at) {
      await client.query(
        `UPDATE refresh_tokens
         SET revoked_at = now()
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [token.user_id],
      );
      rejected = true;
      return null;
    }

    if (new Date(token.expires_at).getTime() <= Date.now()) {
      await client.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [token.id]);
      rejected = true;
      return null;
    }

    const userResult = await client.query<UserRow>(
      `SELECT ${userColumns} FROM users WHERE id = $1`,
      [token.user_id],
    );
    const user = userResult.rows[0];
    if (!user || !user.is_active) {
      rejected = true;
      return null;
    }

    const issued = await issueRefreshToken(client, user.id);
    await client.query(
      `UPDATE refresh_tokens SET revoked_at = now(), replaced_by = $2 WHERE id = $1`,
      [token.id, issued.id],
    );
    return {
      user: toAuthUser(user),
      accessToken: signAccessToken(user.id),
      refreshToken: issued.raw,
    };
  });

  if (rejected || !session) throw new AppError(401, 'UNAUTHORIZED', 'Sign in required');
  return session;
}

export async function logout(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(rawToken)],
  );
}

async function sessionFor(client: PoolClient, row: UserRow): Promise<Session> {
  const issued = await issueRefreshToken(client, row.id);
  return {
    user: toAuthUser(row),
    accessToken: signAccessToken(row.id),
    refreshToken: issued.raw,
  };
}
