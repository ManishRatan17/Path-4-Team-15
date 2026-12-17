import { authRouter, shipmentsRouter } from './modules/index.js';
import { Failure } from './modules/shipments/shipments.service.js';
import { ZodError } from 'zod';
import mongoose from 'mongoose';
import type { ErrorRequestHandler } from 'express';
import cors from 'cors';
import express, { type Application } from 'express';
import { env } from './config/env.js';

export function createApp(): Application {
  const app = express();

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    }),
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use('/api/auth', authRouter);
  app.use('/api/shipments', shipmentsRouter);
  const errors: ErrorRequestHandler = (err, req, res, next) => {
    if (err instanceof Failure)
      return void res.status(err.status).json({ error: err.message });
    if (err instanceof mongoose.Error.VersionError)
      return void res.status(409).json({ error: 'Shipment already updated.' });
    if (err instanceof ZodError || err.status === 400)
      return void res
        .status(400)
        .json({
          error:
            err instanceof ZodError
              ? err.issues[0].message
              : 'Invalid request.',
        });
    console.error(err);
    res.status(500).json({ error: 'Unable to process request.' });
  };
  app.use(errors);
  return app;
}
