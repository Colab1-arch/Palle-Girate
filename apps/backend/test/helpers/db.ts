import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import pg from 'pg';
import { afterEach, beforeEach, inject } from 'vitest';
import { createDb } from '../../src/db/connection.js';
import type { Database } from '../../src/db/database.js';

export interface TestDatabase {
  name: string;
  /** Proprietario (superutente nel container): per fixture e ispezioni. */
  ownerDb: Kysely<Database>;
  /** Ruolo applicativo a privilegi minimi: usato dai servizi sotto test. */
  appDb: Kysely<Database>;
  destroy(): Promise<void>;
}

async function adminQuery(text: string): Promise<void> {
  const cfg = inject('pg');
  const client = new pg.Client({ host: cfg.host, port: cfg.port, user: cfg.ownerUser, password: cfg.ownerPassword, database: 'postgres' });
  await client.connect();
  try {
    await client.query(text);
  } finally {
    await client.end();
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  const cfg = inject('pg');
  const name = `t_${randomUUID().replaceAll('-', '')}`;
  await adminQuery(`CREATE DATABASE ${name} TEMPLATE ${cfg.templateDb}`);
  return connectTestDatabase(name);
}

/** Un database senza template, cioè senza migrazioni né seed: per i test delle migrazioni. */
export async function createEmptyDatabase(): Promise<TestDatabase> {
  const name = `e_${randomUUID().replaceAll('-', '')}`;
  await adminQuery(`CREATE DATABASE ${name}`);
  return connectTestDatabase(name);
}

function connectTestDatabase(name: string): TestDatabase {
  const cfg = inject('pg');
  const base = `postgres://%USER%@${cfg.host}:${cfg.port}/${name}`;
  const ownerDb = createDb(base.replace('%USER%', `${cfg.ownerUser}:${cfg.ownerPassword}`), { maxConnections: 5 });
  const appDb = createDb(base.replace('%USER%', `palle_app:${cfg.appPassword}`), { maxConnections: 30 });
  return {
    name,
    ownerDb,
    appDb,
    async destroy() {
      await appDb.destroy();
      await ownerDb.destroy();
      await adminQuery(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

/** Un database nuovo (copia del template migrato) per ogni test. */
export function useTestDatabase(): () => TestDatabase {
  let current: TestDatabase | undefined;
  beforeEach(async () => {
    current = await createTestDatabase();
  });
  afterEach(async () => {
    await current?.destroy();
    current = undefined;
  });
  return () => {
    if (!current) throw new Error('Database di test non inizializzato');
    return current;
  };
}
