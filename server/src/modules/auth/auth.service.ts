import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { User } from './auth.model.js';
import type { RequestHandler } from 'express';

export async function identity(token: unknown) {
  if (typeof token !== 'string') return;
  try {
    const payload = jwt.verify(token, env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    if (typeof payload === 'string' || !payload.exp || !payload.sub) return;
    const user = await User.findById(payload.sub);
    if (user && !user.disabled)
      return {
        id: user.id as string,
        role: user.role,
        name: user.name,
        expires: payload.exp * 1000,
      };
  } catch {
    return;
  }
}
export type Actor = NonNullable<Awaited<ReturnType<typeof identity>>>;
export const authorize =
  (role?: string): RequestHandler =>
  async (req, res, next) => {
    const user = await identity(
      req.headers.authorization?.match(/^Bearer (.+)$/)?.[1],
    );
    if (!user)
      return void res.status(401).json({ error: 'Please sign in again.' });
    if (role && user.role !== role) return void res.sendStatus(403);
    res.locals.user = user;
    next();
  };
