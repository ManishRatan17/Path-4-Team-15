import cors from 'cors';
import express, { type Application } from 'express';
import { env } from './config/env.js';

export function createApp(): Application {
  const app = express();

  app.use(
    cors({
      origin: env.CLIENT_ORIGIN,
      credentials: true,
    })
  );
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  return app;
}
