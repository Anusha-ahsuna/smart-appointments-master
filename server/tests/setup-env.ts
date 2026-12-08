import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET ||= 'test-access-secret-value';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret-value';
process.env.BCRYPT_ROUNDS = '4';
process.env.APP_TIMEZONE = 'UTC';
process.env.CLIENT_ORIGIN ||= 'http://localhost:5173';
process.env.SEED_DEMO = 'false';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Copy server/.env.example to server/.env, or set DATABASE_URL in CI.');
}

const url = new URL(process.env.DATABASE_URL);
const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
const testName = name.endsWith('_test') ? name : `${name}_test`;
if (!/^[A-Za-z0-9_]+$/.test(testName)) {
  throw new Error(`Refusing to test against database "${testName}"`);
}
url.pathname = `/${testName}`;
process.env.DATABASE_URL = url.toString();
