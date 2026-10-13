import { sql, type Kysely } from 'kysely';
import type { Database } from '../../src/db/database.js';

/** Attende che `count` sessioni del database corrente siano bloccate in attesa di un lock di riga. */
export async function waitForLockWaiters(db: Kysely<Database>, count = 1, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'
    `.execute(db);
    if ((rows[0]?.n ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Nessuna sessione in attesa di lock entro ${timeoutMs} ms`);
}
