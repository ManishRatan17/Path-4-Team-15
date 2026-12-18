import { Router } from 'express';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { User } from './auth.model.js';
import { env } from '../../config/env.js';
import { authorize } from './auth.service.js';
const router = Router();
router.get('/me', authorize(), (_, res) => res.json(res.locals.user));
router.post('/login', async (req, res, next) => {
  try {
    const login = z
      .object({
        email: z.string().trim().toLowerCase().email(),
        password: z.string().min(1).max(72),
      })
      .parse(req.body);
    const user = await User.findOne({ email: login.email }).select('+password');
    if (
      !user ||
      user.disabled ||
      !(await bcrypt.compare(login.password, user.password))
    )
      return void res
        .status(401)
        .json({ error: 'Incorrect email or password.' });
    const token = jwt.sign({}, env.JWT_SECRET, {
      subject: user.id,
      expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    });
    res.json({ token });
  } catch (e) {
    next(e);
  }
});
export default router;
