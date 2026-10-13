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
