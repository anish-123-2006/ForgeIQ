import 'dotenv/config';
import { z } from 'zod';

const booleanFromEnv = z.preprocess((value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return false;
}, z.boolean());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5173'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must contain at least 32 characters'),
  COOKIE_SECURE: booleanFromEnv.default(false),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(8),
  ADMIN_NAME: z.string().optional(),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  DEMO_SALESMAN_PASSWORD: z.string().optional(),
  DEMO_ADMIN_PASSWORD: z.string().optional(),
  DEMO_PRODUCTION_PASSWORD: z.string().optional(),
  DEMO_AUDITOR_PASSWORD: z.string().optional(),
  DEMO_OWNER_PASSWORD: z.string().optional(),
  AI_PROVIDER: z.enum(['disabled', 'openai']).default('disabled'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().min(1).default('gpt-4o-mini'),
});

export const env = schema.parse(process.env);
