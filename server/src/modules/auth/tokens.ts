import crypto from 'crypto';
import type { PoolClient } from 'pg';
import { config } from '../../config';

/** HMAC so a stolen database of token hashes cannot be replayed without the server secret. */
export function hashToken(raw: string): string {
  return crypto.createHmac('sha256', config.jwtRefreshSecret).update(raw).digest('hex');
}

export async function issueRefreshToken(
  client: PoolClient,
  userId: string,
): Promise<{ id: string; raw: string }> {
  const raw = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000);
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [userId, hashToken(raw), expiresAt],
  );
  return { id: inserted.rows[0].id, raw };
}
