import tower from './modules/tower/routes.js';
import {
  authRouter,
  inventoryRouter,
  ordersRouter,
  shipmentsRouter,
} from './modules/index.js';
import procurement from './modules/procurement/routes.js';
import management from './modules/management.routes.js';
import cartRouter from './modules/orders/cart.routes.js';
import { Failure } from './common/failure.js';
import { ZodError } from 'zod';
import mongoose from 'mongoose';
import type { ErrorRequestHandler } from 'express';
import cors from 'cors';
import express, { type Application } from 'express';
import { env } from './config/env.js';

export function createApp(ready: () => boolean = () => true): Application {
  const app = express();

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    }),
  );
  app.use('/api', (_, res, next) => {
    if (ready()) return next();
    res.set('Retry-After', '10').status(503).json({
      error:
        'Database unavailable. The server is reconnecting. Please try again shortly.',
    });
  });
  app.get('/api/health', (_, res) => {
    res.json({ ready: true });
  });
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/tower', tower);
  app.use('/api/procurement', procurement);
  app.use('/api/cart', cartRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/inventory', inventoryRouter);
  app.use('/api/shipments', shipmentsRouter);
  app.use('/api', management);
  const errors: ErrorRequestHandler = (err, req, res, next) => {
    if (err instanceof Failure)
      return void res.status(err.status).json({ error: err.message });
    if (err.code === 11000 || err instanceof mongoose.Error.VersionError)
      return void res
        .status(409)
        .json({ error: 'Record already updated. Check the latest values.' });
    if (
      err instanceof mongoose.Error.ValidationError ||
      err instanceof mongoose.Error.CastError
    )
      return void res.status(400).json({ error: 'Invalid record or balance.' });
    if (err instanceof ZodError || err.status === 400)
      return void res.status(400).json({
        error:
          err instanceof ZodError ? err.issues[0].message : 'Invalid request.',
      });
    console.error('Request failed', err.name, err.code);
    res.status(500).json({ error: 'Unable to process request.' });
  };
  app.use(errors);
  return app;
}
