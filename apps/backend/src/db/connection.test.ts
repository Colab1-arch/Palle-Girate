import { sql } from 'kysely';
import { describe, expect, it, inject } from 'vitest';
import { createDb } from './connection.js';

describe('createDb', () => {
  it('statementTimeoutMs annulla le query troppo lente (57014); senza opzione non c\'è limite', async () => {
    const cfg = inject('pg');
    const url = `postgres://palle_app:${cfg.appPassword}@${cfg.host}:${String(cfg.port)}/postgres`;
    const limited = createDb(url, { maxConnections: 1, statementTimeoutMs: 100, lockTimeoutMs: 5000 });
    const free = createDb(url, { maxConnections: 1 });
    try {
      await expect(sql`SELECT pg_sleep(1)`.execute(limited)).rejects.toMatchObject({ code: '57014' });
      const shown = await sql<{ lock_timeout: string }>`SHOW lock_timeout`.execute(limited);
      expect(shown.rows[0]?.lock_timeout).toBe('5s');
      await expect(sql`SELECT pg_sleep(0.3)`.execute(free)).resolves.toBeDefined();
    } finally {
      await limited.destroy();
      await free.destroy();
    }
  });
});
