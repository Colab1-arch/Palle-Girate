import { z } from 'zod';

const migrateEnvSchema = z.object({
  DATABASE_URL_OWNER: z.string().regex(/^postgres(ql)?:\/\//, 'Deve essere un URL postgres://'),
  APP_DB_PASSWORD: z.string().min(16, 'APP_DB_PASSWORD deve avere almeno 16 caratteri'),
});

export type MigrateEnv = z.infer<typeof migrateEnvSchema>;

export function parseMigrateEnv(env: NodeJS.ProcessEnv = process.env): MigrateEnv {
  return migrateEnvSchema.parse(env);
}

/** Carica il .env della radice del repository se presente (sviluppo locale); in Docker le variabili arrivano da Compose. */
export function loadRootDotEnv(): void {
  try {
    process.loadEnvFile(new URL('../../../../.env', import.meta.url));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

const flag = (fallback: 'true' | 'false') => z.enum(['true', 'false']).default(fallback).transform((v) => v === 'true');

/** Un'origine http(s) "nuda": niente percorso, query, barra finale né schemi diversi (es. javascript:). */
function isBareHttpOrigin(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value;
}

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'Deve essere un URL postgres://'),
  ENCRYPTION_KEYS: z.string().min(1),
  ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),
  APP_ORIGIN: z.url().refine(isBareHttpOrigin, 'APP_ORIGIN deve essere solo schema, host ed eventuale porta, es. https://prenota.example.it'),
  COOKIE_SECURE: flag('true'),
  TRUST_PROXY: flag('false'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  JOBS_ENABLED: flag('true'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  return serverEnvSchema.parse(env);
}
