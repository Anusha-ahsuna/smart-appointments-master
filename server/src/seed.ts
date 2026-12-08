import { config } from './config';
import { migrate } from './db/migrate';
import { pool } from './db/pool';
import { hashPassword } from './modules/auth/password';

const DEMO_PASSWORD = 'StaffPass123';
const CUSTOMER_PASSWORD = 'CustomerPass123';

export async function ensureAdmin(): Promise<void> {
  if (!config.adminEmail || !config.adminPassword) return;
  const passwordHash = await hashPassword(config.adminPassword);
  await pool.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, role)
     VALUES ($1, $2, 'Alder', 'Admin', 'admin')
     ON CONFLICT (email) DO NOTHING`,
    [config.adminEmail.toLowerCase(), passwordHash],
  );
}

export async function seedDemo(): Promise<void> {
  if (config.nodeEnv === 'production') {
    throw new Error('Refusing to seed demo data in production');
  }

  const services = [
    ['Consultation', 'A first session to understand what you need.', 60, 12000],
    ['Follow-up', 'A shorter return visit.', 30, 7500],
    ['Extended session', 'A longer block of uninterrupted time.', 90, 18000],
    ['Intake', 'Paperwork, history, and a plan for the next visit.', 45, 9000],
  ] as const;

  for (const [name, description, duration, price] of services) {
    await pool.query(
      `INSERT INTO services (name, description, duration_minutes, price_cents)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (name) DO NOTHING`,
      [name, description, duration, price],
    );
  }

  const catalog = await pool.query<{ id: string; name: string }>(
    `SELECT id, name FROM services WHERE name = ANY($1::text[])`,
    [services.map((service) => service[0])],
  );
  const byName = new Map(catalog.rows.map((row) => [row.name, row.id]));

  const staffPassword = await hashPassword(DEMO_PASSWORD);
  const people = [
    {
      email: 'mira@alder.test',
      firstName: 'Mira',
      lastName: 'Chen',
      services: ['Consultation', 'Follow-up'],
    },
    {
      email: 'owen@alder.test',
      firstName: 'Owen',
      lastName: 'Park',
      services: ['Consultation', 'Extended session', 'Intake'],
    },
  ];

  for (const person of people) {
    const inserted = await pool.query<{ id: string }>(
      `INSERT INTO users (email, password_hash, first_name, last_name, role)
       VALUES ($1, $2, $3, $4, 'staff')
       ON CONFLICT (email) DO NOTHING
       RETURNING id`,
      [person.email, staffPassword, person.firstName, person.lastName],
    );
    const staffId =
      inserted.rows[0]?.id ??
      (
        await pool.query<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [person.email])
      ).rows[0].id;

    for (const name of person.services) {
      await pool.query(
        `INSERT INTO staff_services (staff_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [staffId, byName.get(name)],
      );
    }

    const existing = await pool.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM staff_availability WHERE staff_id = $1`,
      [staffId],
    );
    if (existing.rows[0].count === 0) {
      for (const weekday of [1, 2, 3, 4, 5]) {
        await pool.query(
          `INSERT INTO staff_availability (staff_id, weekday, start_time, end_time) VALUES ($1, $2, $3, $4)`,
          [staffId, weekday, '09:00', '13:00'],
        );
        await pool.query(
          `INSERT INTO staff_availability (staff_id, weekday, start_time, end_time) VALUES ($1, $2, $3, $4)`,
          [staffId, weekday, '14:00', '17:00'],
        );
      }
    }
  }

  const customerPassword = await hashPassword(CUSTOMER_PASSWORD);
  await pool.query(
    `INSERT INTO users (email, password_hash, first_name, last_name, role)
     VALUES ('quinn@alder.test', $1, 'Quinn', 'Adler', 'customer')
     ON CONFLICT (email) DO NOTHING`,
    [customerPassword],
  );
}

async function main(): Promise<void> {
  await migrate();
  await ensureAdmin();
  await seedDemo();
  await pool.end();
  console.log('Demo data is ready');
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
