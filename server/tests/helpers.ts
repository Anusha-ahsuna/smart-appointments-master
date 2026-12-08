import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app';
import { ADMIN_EMAIL, ADMIN_PASSWORD } from './register-hooks';

let app: Express | undefined;

export function getApp(): Express {
  app ??= createApp();
  return app;
}

export function bearer(token: string): { Authorization: string } {
  return { Authorization: `Bearer ${token}` };
}

export async function login(email: string, password: string): Promise<string> {
  const response = await request(getApp()).post('/api/auth/login').send({ email, password });
  if (response.status !== 200) {
    throw new Error(`Login failed for ${email}: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return response.body.accessToken as string;
}

export async function adminToken(): Promise<string> {
  return login(ADMIN_EMAIL, ADMIN_PASSWORD);
}

export async function registerCustomer(prefix: string): Promise<{ token: string; email: string; id: string }> {
  const email = `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}@example.test`;
  const response = await request(getApp()).post('/api/auth/register').send({
    email,
    password: 'Password123',
    firstName: 'Casey',
    lastName: 'Nguyen',
  });
  if (response.status !== 201) {
    throw new Error(`Register failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  return { token: response.body.accessToken as string, email, id: response.body.user.id as string };
}
