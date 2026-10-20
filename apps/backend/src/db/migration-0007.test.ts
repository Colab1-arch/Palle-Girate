import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyDatabase, type TestDatabase } from '../../test/helpers/db.js';
import { migrateToLatest, migrateUpTo } from './migrate.js';
import { seedInitialData } from './seed.js';

let current: TestDatabase | undefined;

afterEach(async () => {
  await current?.destroy();
  current = undefined;
});

/** Un database migrato fino alla 0006 compresa, con i campi iniziali. */
async function databaseBefore0007(): Promise<TestDatabase> {
  current = await createEmptyDatabase();
  await migrateUpTo(current.ownerDb, '0006_cleanup_grants');
  await seedInitialData(current.ownerDb);
  return current;
}

async function bookingsHasKindColumn(t: TestDatabase): Promise<boolean> {
  const { rows } = await sql<{ n: number }>`
    SELECT count(*)::int AS n FROM information_schema.columns
    WHERE table_name = 'bookings' AND column_name = 'kind'`.execute(t.ownerDb);
  return rows[0]?.n === 1;
}

describe('migrazione 0007', () => {
  it('la 0007 si ferma se trova prenotazioni speciali e non tocca lo schema', async () => {
    const t = await databaseBefore0007();
    await sql`
      INSERT INTO bookings (court_id, customer_id, label, kind, starts_at, ends_at, price_cents)
      SELECT id, NULL, 'x', 'special', '2026-11-03T17:00Z', '2026-11-03T18:00Z', 0 FROM courts WHERE name = 'Tennis 1'`.execute(t.ownerDb);
    await expect(migrateToLatest(t.ownerDb)).rejects.toThrow(/0007.*prenotazioni speciali/s);
    expect(await bookingsHasKindColumn(t)).toBe(true);
  });

  it('la 0007 si ferma se trova serie ricorrenti', async () => {
    const t = await databaseBefore0007();
    await sql`
      INSERT INTO users (id, role, login, password_hash) VALUES ('00000000-0000-7000-8000-000000000001', 'admin', 'admin', 'x')`.execute(t.ownerDb);
    await sql`
      INSERT INTO booking_series (court_id, label, weekday, slot_start_local, slot_count, date_from, date_to, created_by)
      SELECT id, 'x', 2, '18:00', 1, '2026-11-03', '2026-12-01', '00000000-0000-7000-8000-000000000001'
      FROM courts WHERE name = 'Tennis 1'`.execute(t.ownerDb);
    await expect(migrateToLatest(t.ownerDb)).rejects.toThrow(/0007.*serie ricorrenti/s);
    expect(await bookingsHasKindColumn(t)).toBe(true);
  });

  it('senza dati speciali la 0007 passa', async () => {
    const t = await databaseBefore0007();
    expect(await migrateToLatest(t.ownerDb)).toContain('0007_retire_special_bookings');
    expect(await bookingsHasKindColumn(t)).toBe(false);
  });
});
