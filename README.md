# Alder

A small appointment studio: customers book a person and a time, staff accept or turn the visit down, and an admin runs the book. Two requests for the same staff member and the same time cannot both succeed.

This repository is one project with two apps:

- `server` — Express, TypeScript, PostgreSQL
- `client` — React, TypeScript, Vite

There is no Docker. Locally you use the PostgreSQL already installed on the machine. In CI, GitHub Actions installs PostgreSQL with `apt`.

## Read it in this order

1. `server/src/db/migrations/001_init.sql` — the tables, keys, and the overlap rule.
2. `server/src/modules/appointments/booking.ts` — the transaction that makes that rule hold under two simultaneous requests.
3. `server/src/modules/appointments/slots.ts` — how a free time is calculated. Booking uses the same function, so the grid on screen and the rule on the server cannot drift.
4. `server/src/modules/auth/auth.service.ts` — access tokens, refresh rotation, and what happens if a stolen refresh token is reused.
5. `server/src/middleware/auth.ts` — the token says who you are; the `users` row says what you are allowed to do.
6. `client/src/auth.tsx` and `client/src/App.tsx` — the browser keeps the access token in memory and the refresh token in an httpOnly cookie.

## Why a booking cannot be doubled

A check-then-insert is not enough. Two requests can both see an empty calendar and both insert.

The book path does two things inside one transaction:

1. `SELECT id FROM users WHERE id = $staff FOR UPDATE` locks that staff row. The second booking waits until the first commits, then sees the new appointment.
2. The table has an exclusion constraint on `(staff_id, tstzrange(starts_at, ends_at))` for statuses that still occupy the time. PostgreSQL rejects the second insert even if some later code forgets the lock. Cancelled and rejected rows are outside the constraint, so cancelling frees the time.

Touching ranges do not overlap: `[09:00, 10:00)` and `[10:00, 11:00)` are both allowed. That matches the slot grid, which tiles a window by the service duration.

## Auth, in one pass

- Public registration always creates a `customer`. A body field named `role` is ignored.
- Passwords are hashed with bcrypt (via `bcryptjs`, so Windows does not need a native build). Login compares a dummy hash when the email does not exist, and returns the same error for a bad password and an unknown email.
- The access token is a short-lived JWT. It stores the user id, not the role. Every protected request loads the user, so deactivation and role changes apply immediately.
- The refresh token is a random string. The database stores an HMAC of it. On refresh, the old row is revoked and a new token is issued. If a revoked token shows up again, every live session for that user is revoked.
- The refresh token is an httpOnly cookie on `/api/auth`. In development the Vite server proxies `/api`, so the cookie is first-party. Production (Vercel + a separate API host) must use `SameSite=None` and `Secure`.

## Run it locally

PostgreSQL 13 or newer, with `btree_gist` available (it ships with PostgreSQL contrib).

```bash
cd server
copy .env.example .env
```

Edit `DATABASE_URL` so the user and password match your local PostgreSQL.

On this machine the system PostgreSQL on port 5432 needs a password that is not stored anywhere, so the app uses a separate cluster on port 5433, created with the PostgreSQL 18 tools (not Docker):

```bash
pg_ctl -D "%LOCALAPPDATA%\alder-postgres" -l "%LOCALAPPDATA%\alder-postgres\server.log" -o "-p 5433" start
```

`server/.env` already points at `postgres://alder:alder@localhost:5433/smart_appointments`. Change that URL if you would rather use Neon, Supabase, or the service on port 5432.

Then, from the repository root:

```bash
npm install
npm run db:prepare
npm run seed
npm run dev
```

The API listens on `http://localhost:4000`. The app listens on `http://localhost:5173`.

Demo accounts after `npm run seed` (passwords are for local demo data only):

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@alder.test` | value of `ADMIN_PASSWORD` in `server/.env` |
| Staff | `mira@alder.test` | `StaffPass123` |
| Staff | `owen@alder.test` | `StaffPass123` |
| Customer | `quinn@alder.test` | `CustomerPass123` |

`npm test` rewrites `DATABASE_URL` to a database whose name ends in `_test` and creates it if needed. It will not truncate a database that is not a test database.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API and web app together |
| `npm test` | Jest unit tests, Supertest API tests, React Testing Library |
| `npm run lint` | ESLint and TypeScript |
| `npm run build` | Compile the API and the web app |

## API map

| Method | Path | Who |
| --- | --- | --- |
| POST | `/api/auth/register` | public, creates a customer |
| POST | `/api/auth/login` | public |
| POST | `/api/auth/refresh` | refresh cookie |
| POST | `/api/auth/logout` | refresh cookie |
| GET | `/api/auth/me` | signed in |
| GET | `/api/services` | public, active only |
| POST, PATCH | `/api/services` | admin |
| GET | `/api/staff`, `/api/staff/:id/slots` | public |
| PUT | `/api/staff/me/availability` | staff |
| GET | `/api/staff/me/appointments` | staff |
| POST | `/api/staff/appointments/:id/accept` and `reject`, `complete`, `no-show`, `cancel` | assigned staff |
| POST | `/api/appointments` | customer |
| GET | `/api/appointments/me` | customer |
| POST | `/api/appointments/:id/cancel` and `reschedule` | owning customer |
| GET | `/api/admin/stats` and `/appointments`, `/users`, `/services` | admin |
| PATCH | `/api/admin/appointments/:id/status` | admin |
| POST, PATCH | `/api/admin/users` | admin |

## Deploy without containers

- **Database:** create a Postgres database on Neon or Supabase and copy its connection string.
- **API:** a Render web service, root directory `server`, build `npm install && npm run build`, start `npm start`. Set `DATABASE_URL`, both JWT secrets, `CLIENT_ORIGIN` to the Vercel URL, `APP_TIMEZONE`, and `NODE_ENV=production`. Do not set `SEED_DEMO`.
- **Web:** a Vercel project, root directory `client`. Set `VITE_API_URL` to the Render origin with no trailing slash. The browser calls that host and sends the refresh cookie cross-site.

GitHub Actions (`.github/workflows/ci.yml`) installs dependencies, lints, tests, and builds on every push and pull request.

## Limits worth knowing

- Search uses `ILIKE`. That is fine for a studio-sized book. A much larger table would want a trigram index.
- A customer can hold two staff members at the same instant. The constraint is per staff member, which is the rule this product promises.
- Changing a service duration does not rewrite appointments already on the book.
