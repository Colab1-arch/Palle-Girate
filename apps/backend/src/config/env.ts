import { FEATURES, type FeatureName } from '@palle/shared';
import { z } from 'zod';

/**
 * Un URL postgres:// completo (utente, host, database). Il messaggio nomina la variabile ma non riporta mai l'URL:
 * contiene la password. Una password con caratteri speciali (# @ / ? :) spezza l'URL e va codificata.
 */
function postgresUrl(name: string) {
  const hint = `${name} non è un URL postgres:// valido (postgres://utente:password@host:porta/database). Nelle password usa solo lettere e numeri, oppure codifica i caratteri speciali con encodeURIComponent.`;
  return z.string().refine((value) => {
    const url = URL.parse(value);
    return url !== null && (url.protocol === 'postgres:' || url.protocol === 'postgresql:')
      && url.hostname !== '' && url.username !== '' && url.pathname.length > 1;
  }, hint);
}

const migrateEnvSchema = z.object({
  DATABASE_URL_OWNER: postgresUrl('DATABASE_URL_OWNER'),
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

const TRUST_PROXY_UNSAFE = 'TRUST_PROXY=true non è sicuro: indica il numero di proxy davanti al backend (1 con nginx, 2 con Caddy + nginx).';

/** Numero di proxy fidati davanti al backend (0-5). `false` vale 0; `true` è rifiutato: si fiderebbe di un X-Forwarded-For falsificabile. */
const trustProxyHops = z.string().default('0').transform((value, ctx): number => {
  const text = value.trim();
  if (text === 'false') return 0;
  if (text === 'true') {
    ctx.issues.push({ code: 'custom', message: TRUST_PROXY_UNSAFE, input: value });
    return z.NEVER;
  }
  const hops = /^\d$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(hops) || hops > 5) {
    ctx.issues.push({ code: 'custom', message: 'TRUST_PROXY deve essere un numero da 0 a 5 (proxy davanti al backend).', input: value });
    return z.NEVER;
  }
  return hops;
});

/** Elenco di funzioni separate da virgole (spazi e voci vuote ignorati); un nome sconosciuto blocca l'avvio. */
const featureSet = z.string().default('').transform((value, ctx): ReadonlySet<FeatureName> => {
  const known: readonly string[] = FEATURES;
  const names = value.split(',').map((n) => n.trim()).filter((n) => n !== '');
  const unknown = names.filter((n) => !known.includes(n));
  if (unknown.length > 0) {
    ctx.issues.push({ code: 'custom', message: `FEATURES contiene nomi sconosciuti (${unknown.join(', ')}). Valori ammessi: ${FEATURES.join(', ')}.`, input: value });
    return z.NEVER;
  }
  return new Set(names as FeatureName[]);
});

const serverEnvSchema = z.object({
  DATABASE_URL: postgresUrl('DATABASE_URL'),
  ENCRYPTION_KEYS: z.string().min(1),
  ENCRYPTION_ACTIVE_KEY_ID: z.string().min(1),
  APP_ORIGIN: z.url().refine(isBareHttpOrigin, 'APP_ORIGIN deve essere solo schema, host ed eventuale porta, es. https://prenota.example.it'),
  COOKIE_SECURE: flag('true'),
  TRUST_PROXY: trustProxyHops,
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  JOBS_ENABLED: flag('true'),
  FEATURES: featureSet,
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  return serverEnvSchema.parse(env);
}

/**
 * Avviso all'avvio: con COOKIE_SECURE=true su un'origine http:// che non sia localhost il browser non salva il cookie
 * di sessione e nessuno riesce ad accedere. Restituisce il testo dell'avviso, o undefined se la configurazione è coerente.
 */
export function cookieOriginWarning(env: Pick<ServerEnv, 'COOKIE_SECURE' | 'APP_ORIGIN'>): string | undefined {
  if (!env.COOKIE_SECURE) return undefined;
  const url = URL.parse(env.APP_ORIGIN);
  if (url?.protocol !== 'http:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1') return undefined;
  return `COOKIE_SECURE=true con APP_ORIGIN=${env.APP_ORIGIN} su HTTP: il browser non salverà il cookie di sessione e nessuno potrà accedere. Usa HTTPS oppure imposta COOKIE_SECURE=false (solo in una rete locale fidata).`;
}
