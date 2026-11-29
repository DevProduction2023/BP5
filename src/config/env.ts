import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().default('3003'),
  PLATFORM_JWT_SECRET: z.string().min(1),
  REDIS_URL: z.string().min(1),
  GAME_WEBHOOK_SECRET: z.string().min(1),
  PLATFORM_WEBHOOK_URL: z.string().url(),
  DATABASE_URL: z.string().url(),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  
  // Game timers
  PREP_TIMER_MS: z.coerce.number().default(10000),
  BET_TIMER_MS: z.coerce.number().default(60000),
  ROLLING_TIMER_MS: z.coerce.number().default(15000),
  RESULT_TIMER_MS: z.coerce.number().default(15000),
});

export const env = envSchema.parse(process.env);
