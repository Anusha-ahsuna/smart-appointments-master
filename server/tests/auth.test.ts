import request from 'supertest';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './register-hooks';
import { bearer, getApp, registerCustomer } from './helpers';

describe('authentication and authorization', () => {
  it('registers a customer and refuses to honor a requested admin role', async () => {
    const email = `new-${Date.now()}@example.test`;
    const response = await request(getApp())
      .post('/api/auth/register')
      .send({
        email,
        password: 'Password123',
        firstName: 'New',
        lastName: 'Customer',
        role: 'admin',
      })
      .expect(201);

    expect(response.body.user.role).toBe('customer');
    expect(response.body.accessToken).toEqual(expect.any(String));
    expect(String(response.headers['set-cookie'])).toContain('refresh_token');
    expect(response.body.refreshToken).toBeUndefined();
  });

  it('rejects invalid registration input', async () => {
    const response = await request(getApp())
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: 'short', firstName: '', lastName: 'User' })
      .expect(400);
    expect(response.body.error.code).toBe('VALIDATION');
  });

  it('uses the same error for an unknown email and a wrong password', async () => {
    await registerCustomer('known');
    const unknown = await request(getApp())
      .post('/api/auth/login')
      .send({ email: 'missing@example.test', password: 'Password123' })
      .expect(401);
    const wrong = await request(getApp())
      .post('/api/auth/login')
      .send({ email: ADMIN_EMAIL, password: 'Password999' })
      .expect(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('rotates refresh tokens and kills the session if an old token is reused', async () => {
    const agent = request.agent(getApp());
    const login = await agent.post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }).expect(200);
    const oldCookie = String(login.headers['set-cookie']);
    expect(oldCookie).toContain('refresh_token');

    await agent.post('/api/auth/refresh').expect(200);
    await request(getApp()).post('/api/auth/refresh').set('Cookie', oldCookie).expect(401);
    await agent.post('/api/auth/refresh').expect(401);
  });

  it('blocks customers from the admin API and rejects a missing token', async () => {
    const customer = await registerCustomer('blocked');
    await request(getApp()).get('/api/auth/me').expect(401);
    await request(getApp()).get('/api/auth/me').set(bearer(customer.token)).expect(200);
    const forbidden = await request(getApp()).get('/api/admin/stats').set(bearer(customer.token)).expect(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects a deactivated user on the next request', async () => {
    const customer = await registerCustomer('inactive');
    const admin = await request(getApp())
      .post('/api/auth/login')
      .send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
      .expect(200);

    await request(getApp())
      .patch(`/api/admin/users/${customer.id}`)
      .set(bearer(admin.body.accessToken))
      .send({ isActive: false })
      .expect(200);

    await request(getApp()).get('/api/auth/me').set(bearer(customer.token)).expect(401);
    await request(getApp())
      .post('/api/auth/login')
      .send({ email: customer.email, password: 'Password123' })
      .expect(401);
  });
});
