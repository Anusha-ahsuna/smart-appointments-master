import request from 'supertest';
import { adminToken, bearer, getApp, registerCustomer } from './helpers';

describe('admin dashboard', () => {
  it('searches, filters, and paginates appointments, and reports stats', async () => {
    const token = await adminToken();
    const service = await request(getApp())
      .post('/api/services')
      .set(bearer(token))
      .send({
        name: `Intake ${Date.now()}`,
        description: 'History',
        durationMinutes: 30,
        priceCents: 5000,
      })
      .expect(201);

    const staff = await request(getApp())
      .post('/api/admin/users')
      .set(bearer(token))
      .send({
        email: `page-staff-${Date.now()}@example.test`,
        password: 'Password123',
        firstName: 'Owen',
        lastName: 'Park',
        role: 'staff',
        serviceIds: [service.body.service.id],
      })
      .expect(201);

    const customer = await registerCustomer('listed');
    const { pool } = await import('../src/db/pool');
    const starts = new Date('2030-01-06T09:00:00.000Z');
    for (let index = 0; index < 3; index += 1) {
      const start = new Date(starts.getTime() + index * 60 * 60 * 1000);
      const end = new Date(start.getTime() + 30 * 60 * 1000);
      await pool.query(
        `INSERT INTO appointments (customer_id, staff_id, service_id, starts_at, ends_at, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [customer.id, staff.body.user.id, service.body.service.id, start, end],
      );
    }

    const page = await request(getApp())
      .get('/api/admin/appointments')
      .query({ limit: 2, page: 1, status: 'pending', q: 'Casey' })
      .set(bearer(token))
      .expect(200);
    expect(page.body.total).toBe(3);
    expect(page.body.data).toHaveLength(2);

    const stats = await request(getApp()).get('/api/admin/stats').set(bearer(token)).expect(200);
    expect(stats.body.pending).toBeGreaterThanOrEqual(3);
    expect(stats.body.currency).toBe('USD');

    const updated = await request(getApp())
      .patch(`/api/admin/appointments/${page.body.data[0].id}/status`)
      .set(bearer(token))
      .send({ status: 'cancelled', reason: 'Clinic closed' })
      .expect(200);
    expect(updated.body.appointment.status).toBe('cancelled');
  });

  it('rejects a duplicate service name and a staff member with no services', async () => {
    const token = await adminToken();
    const body = {
      name: `Named ${Date.now()}`,
      description: 'Once',
      durationMinutes: 20,
      priceCents: 4000,
    };
    await request(getApp()).post('/api/services').set(bearer(token)).send(body).expect(201);
    const duplicate = await request(getApp()).post('/api/services').set(bearer(token)).send(body).expect(409);
    expect(duplicate.body.error.code).toBe('NAME_TAKEN');

    const missing = await request(getApp())
      .post('/api/admin/users')
      .set(bearer(token))
      .send({
        email: `empty-${Date.now()}@example.test`,
        password: 'Password123',
        firstName: 'No',
        lastName: 'Services',
        role: 'staff',
        serviceIds: [],
      })
      .expect(400);
    expect(missing.body.error.code).toBe('VALIDATION');
  });
});
