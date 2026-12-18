import { randomBytes } from 'crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({
  path:
    process.env.NODE_ENV === 'production' ? ['.env'] : ['.env.local', '.env'],
});

const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  OVERPASS_URL: z
    .string()
    .url()
    .default('https://overpass.private.coffee/api/interpreter'),
  OSRM_URL: z.string().url().default('https://router.project-osrm.org'),
  TRUCK_SPEED_KPH: z.coerce.number().min(1).max(120).default(50),
  TRUCK_SPEED_FACTOR: z.coerce.number().min(0.1).max(1).default(0.85),
  ETA_INTERVAL_SECONDS: z.coerce.number().int().min(30).max(60).default(30),
  ETA_STOP_MINUTES: z.coerce.number().min(0).max(180).default(10),
  MAX_DETOUR_KM: z.coerce.number().min(0).default(15),
  MAX_DETOUR_MINUTES: z.coerce.number().min(0).default(30),
  VEHICLE_CAPACITY_REAMS: z.coerce.number().int().positive().default(1000),
  GPS_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(2000),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGODB_DNS_SERVERS: z.string().optional(),
  PROCUREMENT_SYNTHETIC_URI: z.string().optional(),
  MONGODB_URI: z.string().min(1),
  JWT_SECRET: z
    .string()
    .min(32)
    .refine((value) => value !== 'replace_with_a_secure_random_secret')
    .default(() => randomBytes(32).toString('hex')),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
});

export const env = envSchema.parse(process.env);
