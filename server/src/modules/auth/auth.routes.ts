import { Router } from 'express';
import { z } from 'zod';
import { REFRESH_COOKIE } from '../../config';
import { asyncHandler } from '../../middleware/async';
import { requireAuth } from '../../middleware/auth';
import { parse } from '../../middleware/validate';
import { passwordSchema } from '../../schemas';
import { login, logout, refresh, refreshCookieOptions, registerCustomer, sendSession } from './auth.service';

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: passwordSchema,
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(72),
});

authRouter.post(
  '/register',
  asyncHandler(async (req, res) => {
    const body = parse(registerSchema, req.body);
    // Role is intentionally not accepted. Public registration is always a customer.
    const session = await registerCustomer(body);
    sendSession(res, session, 201);
  }),
);

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const body = parse(loginSchema, req.body);
    const session = await login(body.email, body.password);
    sendSession(res, session);
  }),
);

authRouter.post(
  '/refresh',
  asyncHandler(async (req, res) => {
    const session = await refresh(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    sendSession(res, session);
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    await logout(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    res.clearCookie(REFRESH_COOKIE, refreshCookieOptions());
    res.status(204).send();
  }),
);

authRouter.get('/me', (req, res, next) => {
  requireAuth(req, res, next).catch(next);
}, (req, res) => {
  res.json({ user: req.user });
});
