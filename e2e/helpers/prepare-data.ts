// Preparazione dei dati E2E sul database di sviluppo (127.0.0.1:5432, compose.dev.yaml).
// Gira in un processo figlio con `tsx --conditions=development` (lo avvia global-setup.ts) e usa le funzioni di servizio
// del backend; solo la prenotazione già finita si inserisce con SQL diretto (ruolo owner), perché i servizi rifiutano le
// fasce passate. Non stampa mai segreti: le password finiscono solo nel file ignorato da git FIXTURE_DATA_PATH.
import { localDateOf, slotsForDay } from '@palle/shared';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import process from 'node:process';
import { loadRootDotEnv, parseMigrateEnv, parseServerEnv } from '../../apps/backend/src/config/env.js';
import { createDb } from '../../apps/backend/src/db/connection.js';
import type { ServiceContext, UserActor } from '../../apps/backend/src/domain/context.js';
import { changePassword } from '../../apps/backend/src/modules/accounts/service.js';
import { getAvailability, MAX_BOARD_DAYS } from '../../apps/backend/src/modules/board/service.js';
import { createStandardBooking } from '../../apps/backend/src/modules/bookings/standard.js';
import { getCurrentPriceCents } from '../../apps/backend/src/modules/courts/pricing.js';
import { getSettings } from '../../apps/backend/src/modules/courts/settings.js';
import { markPrivacyRead } from '../../apps/backend/src/modules/customers/privacy.js';
import { createCustomerInPresence } from '../../apps/backend/src/modules/customers/service.js';
import { createFieldCipher, parseKeyRing } from '../../apps/backend/src/security/field-cipher.js';
import { hashPassword } from '../../apps/backend/src/security/password.js';
import { FIXTURE_DATA_PATH, type FixtureCustomer, type FixtureData } from './fixture-data.js';

const DAY_MS = 24 * 60 * 60_000;

/** Password casuale di 24 caratteri: rispetta la politica del backend e cambia a ogni esecuzione. */
const randomPassword = (): string => randomBytes(18).toString('base64url');

loadRootDotEnv();
const env = parseServerEnv();
const db = createDb(env.DATABASE_URL, { maxConnections: 2 });
const ownerDb = createDb(parseMigrateEnv().DATABASE_URL_OWNER, { maxConnections: 1 });
const ctx: ServiceContext = {
  db,
  cipher: createFieldCipher(parseKeyRing(env.ENCRYPTION_KEYS), env.ENCRYPTION_ACTIVE_KEY_ID),
  now: () => new Date(),
};

/**
 * Amministratore esistente (unico account del gestionale: la reception è spenta). Il suo accesso deve essere
 * E2E_ADMIN_EMAIL (maiuscole e minuscole non contano, come all'accesso), altrimenti gli E2E non potrebbero entrare: lo
 * si imposta con admin:set-email. La password non deve essere da cambiare: gli E2E non completano il cambio obbligato.
 */
async function prepareAdmin(): Promise<{ actor: UserActor; email: string; password: string }> {
  const email = process.env.E2E_ADMIN_EMAIL?.trim();
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Mancano E2E_ADMIN_EMAIL e/o E2E_ADMIN_PASSWORD: sono l\'email e la password dell\'amministratore con cui girano gli E2E.');
  }
  const admin = await db
    .selectFrom('users').select(['id', 'login', 'must_change_password']).where('role', '=', 'admin').where('status', '=', 'active')
    .orderBy('created_at').executeTakeFirst();
  if (!admin) throw new Error('Nessun amministratore attivo nel database: crealo con admin:create prima degli E2E.');
  if (admin.login.toLowerCase() !== email.toLowerCase()) {
    throw new Error(
      'L\'accesso dell\'amministratore non è E2E_ADMIN_EMAIL. Impostalo con `npm run admin:set-email -w @palle/backend` '
      + '(oppure correggi E2E_ADMIN_EMAIL) e riprova.',
    );
  }
  if (admin.must_change_password) {
    throw new Error(
      'L\'amministratore deve ancora cambiare la password temporanea e gli E2E non possono farlo: accedi una volta al '
      + 'gestionale, scegli la nuova password, mettila in E2E_ADMIN_PASSWORD e riprova.',
    );
  }
  return { actor: { type: 'user', id: admin.id, role: 'admin' }, email, password };
}

/** Cliente creato al gabbiotto (tessera attiva), con la password già scelta e l'informativa privacy già letta. */
async function prepareCustomer(admin: UserActor): Promise<FixtureCustomer & { id: string }> {
  const suffix = randomBytes(4).toString('hex');
  const temporaryPassword = randomPassword();
  const customer = {
    firstName: 'e2e-Mario',
    lastName: `Moroso-${suffix}`,
    email: `e2e-strike-${suffix}@example.test`,
    password: randomPassword(),
  };
  const { customerId } = await createCustomerInPresence(ctx, admin, {
    firstName: customer.firstName,
    lastName: customer.lastName,
    email: customer.email,
    birthDate: '1985-03-20',
    phone: `+39333${String(randomInt(1_000_000, 10_000_000))}`,
    locale: 'it',
    passwordHash: await hashPassword(temporaryPassword),
  });
  const customerActor: UserActor = { type: 'user', id: customerId, role: 'customer' };
  await changePassword(ctx, customerActor, { currentPassword: temporaryPassword, newPassword: customer.password });
  // Senza questo l'area si aprirebbe sull'informativa privacy invece che sullo stato.
  await markPrivacyRead(ctx, customerActor);
  return { ...customer, id: customerId };
}

/** Prenotazione futura in una fascia libera della bacheca: lo scenario 1 controlla che non mostri chi l'ha fatta. */
async function bookFutureSlot(admin: UserActor, customerId: string): Promise<string> {
  const now = new Date();
  for (let day = 1; day < MAX_BOARD_DAYS; day++) {
    const date = localDateOf(new Date(now.getTime() + day * DAY_MS));
    const courts = await getAvailability(db, { from: date, days: 1 }, now);
    for (const court of courts) {
      const free = court.days[0]?.slots.find((slot) => slot.status === 'free');
      if (!free) continue;
      await createStandardBooking(ctx, admin, { customerId, courtId: court.courtId, startsAt: new Date(free.startsAt) });
      return date;
    }
  }
  throw new Error('Nessuna fascia libera sulla bacheca per la prenotazione futura del cliente E2E.');
}

/**
 * Prenotazione già finita e non pagata (payment_state «due»): il job di fine fascia del container le assegnerà lo strike.
 * Si cerca, a partire da ieri, la prima fascia senza prenotazioni attive (il vincolo di non sovrapposizione decide).
 */
async function insertEndedUnpaidBooking(admin: UserActor, customerId: string): Promise<number> {
  const now = new Date();
  const { hours } = await getSettings(db);
  const courts = await db.selectFrom('courts').select(['id', 'slot_minutes']).where('active', '=', true).orderBy('sort_order').execute();
  for (let daysBack = 1; daysBack <= 30; daysBack++) {
    const date = localDateOf(new Date(now.getTime() - daysBack * DAY_MS));
    for (const court of courts) {
      const priceCents = await getCurrentPriceCents(db, court.id, now);
      for (const slot of slotsForDay(date, court.slot_minutes, hours)) {
        const row = await ownerDb
          .insertInto('bookings')
          .values({
            court_id: court.id,
            customer_id: customerId,
            kind: 'standard',
            starts_at: slot.startsAt,
            ends_at: slot.endsAt,
            price_cents: priceCents,
            created_by: admin.id,
            created_at: new Date(slot.startsAt.getTime() - DAY_MS),
          })
          .onConflict((oc) => oc.doNothing())
          .returning('id')
          .executeTakeFirst();
        if (row) return priceCents;
      }
    }
  }
  throw new Error('Nessuna fascia passata libera negli ultimi 30 giorni per la prenotazione non pagata.');
}

try {
  const admin = await prepareAdmin();
  const customer = await prepareCustomer(admin.actor);
  const boardDay = await bookFutureSlot(admin.actor, customer.id);
  const unpaidPriceCents = await insertEndedUnpaidBooking(admin.actor, customer.id);
  const data: FixtureData = {
    admin: { email: admin.email, password: admin.password },
    strikeCustomer: {
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email,
      password: customer.password,
      unpaidPriceCents,
    },
    boardDay,
  };
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- cartella costante e2e/.auth
  mkdirSync(dirname(FIXTURE_DATA_PATH), { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- percorso costante FIXTURE_DATA_PATH
  writeFileSync(FIXTURE_DATA_PATH, JSON.stringify(data, null, 2), { mode: 0o600 });
} catch (error) {
  // Solo il messaggio: niente oggetti di configurazione che potrebbero contenere URL con password.
  console.error('Preparazione dei dati E2E non riuscita:', error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await Promise.all([db.destroy(), ownerDb.destroy()]);
}
