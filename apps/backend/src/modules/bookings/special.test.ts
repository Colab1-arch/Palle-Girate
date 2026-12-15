import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../../test/helpers/db.js';
import {
  courtByName, customerActor, expectDomainError, insertBookingRow, insertCustomer, insertStaff, insertStrikeRow, makeCtx, rome,
} from '../../../test/helpers/fixtures.js';
import { createSpecialBooking } from './special.js';
import { createStandardBooking } from './standard.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

async function setup() {
  const t = db();
  return { t, ctx: makeCtx(t.appDb, NOW), reception: await insertStaff(t.ownerDb, 'reception'), calcio: await courtByName(t.ownerDb, 'Calcio') };
}

describe('createSpecialBooking', () => {
  it('giornata intera con etichetta: prezzo di default = somma delle fasce', async () => {
    const { ctx, reception, calcio } = await setup();
    const b = await createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 10, label: 'Torneo scuola' });
    expect(b).toMatchObject({ kind: 'special', customer_id: null, label: 'Torneo scuola', price_cents: 60000, payment_state: 'due' });
    expect(b.ends_at.toISOString()).toBe(rome('2026-11-07T23:00').toISOString());
  });

  it('non può sovrapporsi ad altre prenotazioni del campo', async () => {
    const { t, ctx, reception, calcio } = await setup();
    await insertBookingRow(t.ownerDb, { customerId: await insertCustomer(t.ownerDb), courtName: 'Calcio', startsAt: rome('2026-11-07T14:00') });
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 10, label: 'Evento' }),
      'SLOT_TAKEN',
    );
  });

  it('prezzo diverso solo con nota', async () => {
    const { ctx, reception, calcio } = await setup();
    const input = { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 2, label: 'Evento', priceCents: 5000 };
    await expectDomainError(createSpecialBooking(ctx, reception, input), 'INVALID_INPUT');
    const b = await createSpecialBooking(ctx, reception, { ...input, priceNote: 'Sconto associazione' });
    expect(b).toMatchObject({ price_cents: 5000, price_note: 'Sconto associazione' });
  });

  it('prezzo oltre il massimo consentito (10.000.000 centesimi): INVALID_INPUT, non un errore grezzo del database', async () => {
    const { ctx, reception, calcio } = await setup();
    const input = { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 2, label: 'Evento', priceNote: 'Prezzo eccessivo' };
    await expectDomainError(createSpecialBooking(ctx, reception, { ...input, priceCents: 10_000_001 }), 'INVALID_INPUT');
    const atLimit = await createSpecialBooking(ctx, reception, { ...input, priceCents: 10_000_000 });
    expect(atLimit.price_cents).toBe(10_000_000);
  });

  it('collegata a un cliente: serve idoneità, ma niente limite 3/14, orizzonte o divieto di sovrapposizione', async () => {
    const { t, ctx, reception } = await setup();
    const tennis1 = await courtByName(t.ownerDb, 'Tennis 1');
    const tennis2 = await courtByName(t.ownerDb, 'Tennis 2');
    const customerId = await insertCustomer(t.ownerDb);
    for (const day of ['03', '04', '05']) {
      await createStandardBooking(ctx, customerActor(customerId), { customerId, courtId: tennis1.id, startsAt: rome(`2026-11-${day}T18:00`) });
    }
    await createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-11-03T18:00'), slotCount: 1, customerId });
    await createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-12-20T18:00'), slotCount: 1, customerId });

    const blocked = await insertCustomer(t.ownerDb);
    await insertStrikeRow(t.ownerDb, blocked);
    await insertStrikeRow(t.ownerDb, blocked);
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: tennis2.id, startsAt: rome('2026-11-06T18:00'), slotCount: 1, customerId: blocked }),
      'STRIKE_BLOCKED',
    );
  });

  it('collegata a un cliente: la tessera deve coprire la data, scaduta è CARD_EXPIRED', async () => {
    const { t, ctx, reception, calcio } = await setup();
    const customerId = await insertCustomer(t.ownerDb, { cardValidUntil: '2026-11-07' });
    await createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T21:30'), slotCount: 1, customerId });
    await expect(
      createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-08T08:00'), slotCount: 1, customerId }),
    ).rejects.toMatchObject({ code: 'CARD_EXPIRES_BEFORE_SLOT', details: { validUntil: '2026-11-07' } });
    const expired = await insertCustomer(t.ownerDb, { cardValidUntil: '2026-11-01' });
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-09T08:00'), slotCount: 1, customerId: expired }),
      'CARD_EXPIRED',
    );
  });

  it('validazioni e permessi', async () => {
    const { t, ctx, reception, calcio } = await setup();
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T20:00'), slotCount: 3, label: 'X' }), 'SLOT_NOT_ON_GRID');
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 1 }), 'INVALID_INPUT');
    await expectDomainError(createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-01T08:00'), slotCount: 1, label: 'X' }), 'SLOT_IN_PAST');
    const customerId = await insertCustomer(t.ownerDb);
    await expectDomainError(
      createSpecialBooking(ctx, customerActor(customerId), { courtId: calcio.id, startsAt: rome('2026-11-07T08:00'), slotCount: 1, label: 'X' }),
      'FORBIDDEN',
    );
  });
});

describe('createSpecialBooking a durata libera (M1)', () => {
  it('tennis 15:00–18:30: prezzo proposto in proporzione (3 h 30 = 3,5 × tariffa)', async () => {
    const { t, ctx, reception } = await setup();
    const tennis = await courtByName(t.ownerDb, 'Tennis 1');
    const b = await createSpecialBooking(ctx, reception, { courtId: tennis.id, startsAt: rome('2026-11-07T15:00'), endsAt: rome('2026-11-07T18:30'), label: 'Corso' });
    expect(b.ends_at.toISOString()).toBe(rome('2026-11-07T18:30').toISOString());
    // Tariffa del tennis 18 € l'ora (seed): 3,5 × 1800 = 6300 centesimi (spec §7.4).
    expect(b.price_cents).toBe(6300);
  });

  it('inizio e fine a qualsiasi quarto d\'ora, anche fuori dalla durata standard', async () => {
    const { ctx, reception, calcio } = await setup();
    const b = await createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T08:15'), endsAt: rome('2026-11-07T08:45'), label: 'Manutenzione', priceCents: 0, priceNote: 'Interna' });
    expect(b).toMatchObject({ price_cents: 0 });
  });

  it('rifiuta fine non sui quarti, oltre la chiusura o senza durata', async () => {
    const { ctx, reception, calcio } = await setup();
    const at = (a: string, b: string) => createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome(`2026-11-07T${a}`), endsAt: rome(`2026-11-07T${b}`), label: 'X' });
    await expectDomainError(at('10:00', '10:10'), 'SLOT_NOT_ON_GRID');
    await expectDomainError(at('22:00', '23:15'), 'SLOT_NOT_ON_GRID');
    await expectDomainError(at('10:00', '10:00'), 'SLOT_NOT_ON_GRID');
  });

  it('serve la fine oppure il numero di durate, non tutti e due', async () => {
    const { ctx, reception, calcio } = await setup();
    await expectDomainError(
      createSpecialBooking(ctx, reception, { courtId: calcio.id, startsAt: rome('2026-11-07T10:00'), endsAt: rome('2026-11-07T11:00'), slotCount: 1, label: 'X' }),
      'INVALID_INPUT',
    );
  });
});
