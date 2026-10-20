import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './database.js';

// Le colonne DATE restano stringhe 'YYYY-MM-DD': la conversione di pg in Date userebbe il fuso del server.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export interface DbOptions {
  maxConnections?: number;
  /** Tempo massimo di una singola query (ms): oltre, PostgreSQL la annulla (errore 57014). Assente = nessun limite. */
  statementTimeoutMs?: number;
  /** Tempo massimo di attesa di un lock (ms): oltre, PostgreSQL annulla l'attesa (errore 55P03). Assente = nessun limite. */
  lockTimeoutMs?: number;
}

/** Opzioni di avvio della sessione PostgreSQL (`-c nome=valore`); undefined se non serve nessun limite. */
function startupOptions(options: DbOptions): string | undefined {
  const settings: string[] = [];
  if (options.statementTimeoutMs !== undefined) settings.push(`-c statement_timeout=${String(Math.trunc(options.statementTimeoutMs))}`);
  if (options.lockTimeoutMs !== undefined) settings.push(`-c lock_timeout=${String(Math.trunc(options.lockTimeoutMs))}`);
  return settings.length > 0 ? settings.join(' ') : undefined;
}

export function createDb(connectionString: string, options: DbOptions = {}): Kysely<Database> {
  const startup = startupOptions(options);
  const pool = new pg.Pool({ connectionString, max: options.maxConnections ?? 10, ...(startup ? { options: startup } : {}) });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
