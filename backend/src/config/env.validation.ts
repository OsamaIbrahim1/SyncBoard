export interface Env {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  ACCESS_TTL_SECONDS: number;
  CORS_ORIGINS: string;
  REDIS_URL: string;
}

function required(raw: Record<string, unknown>, key: string): string {
  const v = raw[key];
  if (typeof v !== 'string' || v.length === 0) throw new Error(`Missing required environment variable: ${key}`);
  return v;
}

function positiveNumber(raw: Record<string, unknown>, key: string, fallback: number): number {
  const v = raw[key];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Environment variable ${key} must be a positive number`);
  return n;
}

// Fails at startup, not on the first request.
export function validateEnv(raw: Record<string, unknown>): Env {
  const secret = required(raw, 'JWT_SECRET');
  if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters long');
  return {
    NODE_ENV: typeof raw.NODE_ENV === 'string' ? raw.NODE_ENV : 'development',
    PORT: positiveNumber(raw, 'PORT', 3000),
    DATABASE_URL: required(raw, 'DATABASE_URL'),
    JWT_SECRET: secret,
    ACCESS_TTL_SECONDS: positiveNumber(raw, 'ACCESS_TTL_SECONDS', 3600),
    CORS_ORIGINS: typeof raw.CORS_ORIGINS === 'string' ? raw.CORS_ORIGINS : '',
    // Empty = one server instance, rooms live in memory. Set it to run several instances.
    REDIS_URL: typeof raw.REDIS_URL === 'string' ? raw.REDIS_URL : '',
  };
}
