import type { DeletionOutcome } from '@palle/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/database.js';
import { writeAudit } from '../../domain/audit.js';
import { actorUserId, SYSTEM_ACTOR, type Actor, type ServiceContext, type Trx, type UserActor } from '../../domain/context.js';
import { DomainError } from '../../domain/errors.js';
import { enqueueNotification, TEMPLATES } from '../../domain/outbox.js';
import type { Job } from '../../jobs/scheduler.js';
import { revokeAllSessions } from '../../security/sessions.js';
import { lockCourtForBooking } from '../courts/repository.js';
import { lockCustomerOrFail } from '../customers/repository.js';
import { getOpenDebt } from '../payments/service.js';

export type { DeletionOutcome };

/** Tentativi massimi quando una prenotazione su un campo non bloccato arriva prima del lock del cliente. */
const MAX_ATTEMPTS = 3;
/**
 * Hash che nessuna password può verificare: non è un hash Argon2 valido, quindi verifyPassword restituisce
 * sempre false (senza lanciare) e il login risponde INVALID_CREDENTIALS.
 */
const UNUSABLE_PASSWORD_HASH = '!account-deleted';

class CourtSetChanged extends Error {}

function requireCustomer(actor: Actor): UserActor {
  if (actor.type !== 'user' || actor.role !== 'customer') throw new DomainError('FORBIDDEN');
  return actor;
}

/** Campi delle prenotazioni future attive del cliente, in ordine di id (l'ordine dei lock). */
async function futureCourtIds(trx: Trx, customerId: string, now: Date): Promise<string[]> {
  const rows = await trx
    .selectFrom('bookings')
    .select('court_id')
    .distinct()
    .where('customer_id', '=', customerId)
    .where('state', '=', 'active')
    .where('starts_at', '>', now)
    .orderBy('court_id')
    .execute();
  return rows.map((r) => r.court_id);
}

/**
 * Esegue `body` in una transazione con i lock nell'ordine del progetto: campi delle prenotazioni future (per id),
 * poi cliente. Se dopo il lock del cliente compare una prenotazione futura su un campo non bloccato (inserita nel
 * frattempo), il tentativo si annulla e si ripete; dopo MAX_ATTEMPTS → INVALID_STATE.
 */
async function withCustomerLocks<T>(ctx: ServiceContext, customerId: string, now: Date, body: (trx: Trx) => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await ctx.db.transaction().execute(async (trx) => {
        const courtIds = await futureCourtIds(trx, customerId, now);
        for (const courtId of courtIds) await lockCourtForBooking(trx, courtId);
        await lockCustomerOrFail(trx, customerId);
        const locked = new Set(courtIds);
        if ((await futureCourtIds(trx, customerId, now)).some((id) => !locked.has(id))) throw new CourtSetChanged();
        return body(trx);
      });
    } catch (error) {
      if (!(error instanceof CourtSetChanged)) throw error;
    }
  }
  throw new DomainError('INVALID_STATE', 'Prenotazioni in corso di modifica: riprova');
}

/**
 * Debito aperto ai fini della cancellazione: multe e cancellazioni tardive non pagate, più le prenotazioni attive
 * non pagate già iniziate (in corso, o finite e non ancora elaborate dal job di fine fascia).
 */
export async function deletionDebtCents(db: Kysely<Database>, customerId: string, now: Date): Promise<number> {
  const { totalCents } = await getOpenDebt(db, customerId);
  const started = await db
    .selectFrom('bookings')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<string>('price_cents'), sql<string>`0`).as('cents'))
    .where('customer_id', '=', customerId)
    .where('state', '=', 'active')
    .where('payment_state', '=', 'due')
    .where('starts_at', '<=', now)
    .executeTakeFirstOrThrow();
  return totalCents + Number(started.cents);
}

/**
 * Anonimizzazione (§2.9 adattato a D21), dopo i lock di campi e cliente. `actor` è il cliente se l'ha chiesta lui,
 * il sistema se la esegue il job (cancelled_by NULL).
 */
async function anonymize(trx: Trx, actor: Actor, customerId: string, now: Date): Promise<void> {
  // Ordine dei lock: cliente → riga users → prenotazioni (bloccate dall'UPDATE più sotto).
  await trx.selectFrom('users').select('id').where('id', '=', customerId).forUpdate().executeTakeFirstOrThrow();

  // 1. Prenotazioni future: senza costi; le già pagate finiscono nei «Rimborsi da effettuare».
  const cancelled = await trx
    .updateTable('bookings')
    .set({
      state: sql<'closure_cancelled' | 'cancelled'>`CASE WHEN payment_state = 'paid' THEN 'closure_cancelled' ELSE 'cancelled' END`,
      payment_state: sql<'paid' | 'none'>`CASE WHEN payment_state = 'paid' THEN 'paid' ELSE 'none' END`,
      cancelled_at: now,
      cancelled_by: actorUserId(actor),
      cancel_reason: 'account_deleted',
    })
    .where('customer_id', '=', customerId)
    .where('state', '=', 'active')
    .where('starts_at', '>', now)
    .returning(['id', 'payment_state'])
    .execute();
  const counts = { cancelledBookings: cancelled.length, refundsDue: cancelled.filter((b) => b.payment_state === 'paid').length };

  // 2. Messaggio finale, prima di toccare i dati (solo outbox, D21).
  await enqueueNotification(trx, {
    channel: 'customer', userId: customerId, template: TEMPLATES.accountDeleted, params: counts,
    dedupeKey: `account_deleted:${customerId}`, scheduledFor: now,
  });

  // 3. Dati personali.
  await trx
    .updateTable('customers')
    .set({
      first_name: 'Cliente cancellato',
      last_name: sql<string>`'#' || user_id::text`,
      birth_date: null,
      email: null,
      phone_enc: null,
      status: 'anonymized',
      anonymized_at: now,
    })
    .where('user_id', '=', customerId)
    .execute();

  // 4. Testi delle contestazioni: le righe restano con il loro esito.
  await trx.updateTable('disputes').set({ message: null, resolution_note: null }).where('customer_id', '=', customerId).execute();

  // 5. Tessera.
  await trx
    .updateTable('cards')
    .set({ status: 'deactivated', block_reason: null, block_note: null })
    .where('customer_id', '=', customerId)
    .where('status', 'in', ['pending', 'active', 'blocked'])
    .execute();

  // 6. Sessioni.
  await revokeAllSessions(trx, customerId, now);
  await trx.updateTable('sessions').set({ user_agent: null }).where('user_id', '=', customerId).execute();

  // 7. Login.
  await trx
    .updateTable('users')
    .set({ login: sql<string>`'deleted:' || id::text`, status: 'disabled', password_hash: UNUSABLE_PASSWORD_HASH, updated_at: now })
    .where('id', '=', customerId)
    .execute();

  // 8. Storico: solo conteggi.
  await writeAudit(trx, actor, now, { action: 'customer.anonymized', entityType: 'customer', entityId: customerId, details: counts });
}

async function customerStatus(trx: Trx, customerId: string) {
  return (await trx.selectFrom('customers').select('status').where('user_id', '=', customerId).executeTakeFirstOrThrow()).status;
}

/** Cliente per sé: senza debito anonimizza subito, altrimenti l'account va in deletion_pending. */
export async function requestAccountDeletion(ctx: ServiceContext, actor: Actor): Promise<DeletionOutcome> {
  const customer = requireCustomer(actor);
  const now = ctx.now();
  return withCustomerLocks(ctx, customer.id, now, async (trx): Promise<DeletionOutcome> => {
    if ((await customerStatus(trx, customer.id)) !== 'active') throw new DomainError('INVALID_STATE', 'Cancellazione già richiesta o eseguita');
    const openDebtCents = await deletionDebtCents(trx, customer.id, now);
    if (openDebtCents === 0) {
      await anonymize(trx, customer, customer.id, now);
      return { status: 'anonymized' };
    }
    await trx.updateTable('customers').set({ status: 'deletion_pending', deletion_requested_at: now }).where('user_id', '=', customer.id).execute();
    await enqueueNotification(trx, {
      channel: 'customer', userId: customer.id, template: TEMPLATES.accountDeletionPending, params: { openDebtCents }, scheduledFor: now,
    });
    await writeAudit(trx, customer, now, {
      action: 'customer.deletion_requested', entityType: 'customer', entityId: customer.id, details: { openDebtCents },
    });
    return { status: 'deletion_pending', openDebtCents };
  });
}

/** Solo da deletion_pending: l'account torna active. */
export async function withdrawAccountDeletion(ctx: ServiceContext, actor: Actor): Promise<void> {
  const customer = requireCustomer(actor);
  const now = ctx.now();
  await ctx.db.transaction().execute(async (trx) => {
    await lockCustomerOrFail(trx, customer.id);
    if ((await customerStatus(trx, customer.id)) !== 'deletion_pending') throw new DomainError('INVALID_STATE', 'Nessuna richiesta di cancellazione in attesa');
    await trx.updateTable('customers').set({ status: 'active', deletion_requested_at: null }).where('user_id', '=', customer.id).execute();
    await writeAudit(trx, customer, now, { action: 'customer.deletion_withdrawn', entityType: 'customer', entityId: customer.id });
  });
}

/** Ricontrolla tutto sotto lock: se il cliente non è più in attesa o ha ancora debito, non fa nulla. */
async function anonymizeIfDebtCleared(ctx: ServiceContext, customerId: string, now: Date): Promise<boolean> {
  return withCustomerLocks(ctx, customerId, now, async (trx) => {
    if ((await customerStatus(trx, customerId)) !== 'deletion_pending') return false;
    if ((await deletionDebtCents(trx, customerId, now)) > 0) return false;
    await anonymize(trx, SYSTEM_ACTOR, customerId, now);
    return true;
  });
}

/**
 * Job (spec §6.10): ogni cliente deletion_pending senza più debito viene anonimizzato, una transazione per cliente.
 * Il riesame lo fa il job e non il pagamento, per non invertire l'ordine dei lock (campo → cliente).
 */
export async function processPendingDeletions(ctx: ServiceContext): Promise<{ anonymized: number; failures: { customerId: string; error: string }[] }> {
  const now = ctx.now();
  const pending = await ctx.db
    .selectFrom('customers')
    .select('user_id')
    .where('status', '=', 'deletion_pending')
    .orderBy('deletion_requested_at')
    .orderBy('user_id')
    .execute();
  let anonymized = 0;
  const failures: { customerId: string; error: string }[] = [];
  for (const { user_id: customerId } of pending) {
    try {
      // Controllo preliminare senza lock: chi ha ancora debito non blocca i campi a ogni giro.
      if ((await deletionDebtCents(ctx.db, customerId, now)) > 0) continue;
      if (await anonymizeIfDebtCleared(ctx, customerId, now)) anonymized++;
    } catch (error) {
      // Un cliente "avvelenato" non ferma gli altri; resta in attesa per il prossimo giro (solo il messaggio, niente dati personali).
      failures.push({ customerId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { anonymized, failures };
}

export const pendingDeletionsJob: Job = {
  name: 'pending-deletions',
  run: async (ctx) => ({ ...(await processPendingDeletions(ctx)) }),
};
