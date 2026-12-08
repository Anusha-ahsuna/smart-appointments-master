import { ensureDatabase } from '../src/db/prepare';
import { pool } from '../src/db/pool';
import { migrate } from '../src/db/migrate';
import { hashPassword } from '../src/modules/auth/password';

export const ADMIN_EMAIL = 'admin@alder.test';
export const ADMIN_PASSWORD = 'AdminPass123';

let adminHash = '';

beforeAll(async () => {
  await ensureDatabase(process.env.DATABASE_URL as string);
  await migrate();
  adminHash = await hashPassword(ADMIN_PASSWORD);
});

beforeEach(async () => {
  await pool.query(`
    TRUNCATE TABLE
      appointments,
      staff_availability,
      staff_services,
      refresh_tokens,
      services,
      users
    RESTART IDENTITY CASCADE
  `);
  await pool.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, role)
     VALUES ($1, $2, 'Alder', 'Admin', 'admin')`,
    [ADMIN_EMAIL, adminHash],
  );
});

afterAll(async () => {
  await pool.end();
});
