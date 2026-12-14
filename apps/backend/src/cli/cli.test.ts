import { describe, expect, it } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertCustomer, insertStaff, rome, testCipher } from '../../test/helpers/fixtures.js';
import { authenticate } from '../modules/accounts/service.js';
import { PHONE_CONTEXT } from '../modules/customers/service.js';
import { createFieldCipher, parseKeyRing } from '../security/field-cipher.js';
import { hashPassword } from '../security/password.js';
import { createSession, resolveSession } from '../security/sessions.js';
import { createAdminAccount } from './admin-create.js';
import { setAdminEmail } from './admin-set-email.js';
import { runEmergencyReset } from './admin-emergency-reset.js';
import type { CliIo } from './io.js';
import { rotateEncryptedFields } from './keys-rotate.js';

const db = useTestDatabase();
const NOW = rome('2026-11-02T10:00');

function fakeIo(answers: string[], interactive = true): { io: CliIo; output: string[] } {
  const output: string[] = [];
  return {
    output,
    io: {
      interactive,
      ask: (question) => {
        output.push(question);
        return Promise.resolve(answers.shift() ?? '');
      },
      print: (message) => output.push(message),
    },
  };
}

const passwordIn = (output: string[]) => /: ([A-Za-z0-9]{16})$/.exec(output.find((l) => l.includes('mostrata una sola volta')) ?? '')?.[1] ?? '';

describe('admin:create', () => {
  it('chiede l\'email, la salva in minuscolo e stampa la password temporanea', async () => {
    const { appDb } = db();
    const first = fakeIo([' Gabbiotto@Example.test ']);
    expect(await createAdminAccount(appDb, first.io, NOW)).toBe(0);
    expect(first.output[0]).toBe('Email dell\'amministratore: ');
    expect(await authenticate(appDb, 'gabbiotto@example.test', passwordIn(first.output))).toMatchObject({ role: 'admin', mustChangePassword: true });
    const second = fakeIo(['altro@example.test']);
    expect(await createAdminAccount(appDb, second.io, NOW)).toBe(1);
    expect(second.output.join('\n')).toContain('Esiste già un amministratore');
  });

  it('rifiuta un\'email non valida', async () => {
    const t = db();
    const run = fakeIo(['gabbiotto']);
    expect(await createAdminAccount(t.appDb, run.io, NOW)).toBe(1);
    expect(run.output).toContain('Email non valida.');
    expect(await t.ownerDb.selectFrom('users').select('id').where('role', '=', 'admin').execute()).toHaveLength(0);
  });

  it('rifiuta un\'email già usata da un cliente', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    const { login } = await t.ownerDb.selectFrom('users').select('login').where('id', '=', customerId).executeTakeFirstOrThrow();
    const run = fakeIo([login]);
    expect(await createAdminAccount(t.appDb, run.io, NOW)).toBe(1);
    expect(run.output).toContain('Email già in uso oppure amministratore già presente: comando annullato.');
    expect(await t.ownerDb.selectFrom('users').select('id').where('role', '=', 'admin').execute()).toHaveLength(0);
  });
});

describe('admin:set-email', () => {
  it('assegna l\'email all\'admin esistente, che poi entra con quella', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    await t.ownerDb.updateTable('users').set({ password_hash: await hashPassword('Tennis sul lago 7') }).where('id', '=', admin.id).execute();
    const run = fakeIo([' Nuova@Example.test ']);
    expect(await setAdminEmail(t.appDb, run.io, NOW)).toBe(0);
    expect(run.output).toContain('Nuova email dell\'amministratore: ');
    expect(run.output).toContain('Da ora l\'amministratore accede con nuova@example.test.');
    const row = await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow();
    expect(row.login).toBe('nuova@example.test');
    expect(await authenticate(t.appDb, 'nuova@example.test', 'Tennis sul lago 7')).toMatchObject({ id: admin.id, role: 'admin' });
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'actor_type']).where('action', '=', 'admin.email_set').execute();
    expect(audit).toEqual([{ action: 'admin.email_set', actor_type: 'cli' }]);
  });

  it('senza admin dice di usare admin:create e non tocca nulla', async () => {
    const t = db();
    const run = fakeIo(['nuova@example.test']);
    expect(await setAdminEmail(t.appDb, run.io, NOW)).toBe(1);
    expect(run.output.join('\n')).toContain('admin:create');
    expect(await t.ownerDb.selectFrom('users').select('id').execute()).toHaveLength(0);
  });

  it('rifiuta un\'email già usata da un altro account e lascia il login di prima', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const before = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login;
    const customerId = await insertCustomer(t.ownerDb);
    const { login } = await t.ownerDb.selectFrom('users').select('login').where('id', '=', customerId).executeTakeFirstOrThrow();
    const run = fakeIo([login]);
    expect(await setAdminEmail(t.appDb, run.io, NOW)).toBe(1);
    expect(run.output).toContain('Email già usata da un altro account: comando annullato.');
    expect((await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login).toBe(before);
  });

  it('rifiuta un\'email non valida', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const before = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login;
    const run = fakeIo(['non-una-email']);
    expect(await setAdminEmail(t.appDb, run.io, NOW)).toBe(1);
    expect(run.output).toContain('Email non valida.');
    expect((await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login).toBe(before);
  });
});

describe('admin:emergency-reset (D13)', () => {
  it('senza terminale interattivo non fa nulla', async () => {
    const t = db();
    await insertStaff(t.ownerDb, 'admin');
    expect(await runEmergencyReset(t.appDb, fakeIo(['si', 'si', 'Procedi'], false).io, NOW)).toBe(1);
  });

  it('qualsiasi risposta diversa dalle tre conferme annulla', async () => {
    const t = db();
    await insertStaff(t.ownerDb, 'admin');
    for (const answers of [['no'], ['si', 'no'], ['si', 'si', 'procedi'], ['si', 'si', 'Procedi!']]) {
      const run = fakeIo(answers);
      expect(await runEmergencyReset(t.appDb, run.io, NOW), JSON.stringify(answers)).toBe(1);
      expect(run.output.join('\n')).toContain('Operazione annullata');
    }
  });

  it('con le tre conferme: password temporanea, sessioni revocate, storico e avviso allo staff', async () => {
    const t = db();
    const admin = await insertStaff(t.ownerDb, 'admin');
    const login = (await t.ownerDb.selectFrom('users').select('login').where('id', '=', admin.id).executeTakeFirstOrThrow()).login;
    const session = await createSession(t.appDb, admin, NOW);
    const run = fakeIo(['si', 'si', 'Procedi']);
    expect(await runEmergencyReset(t.appDb, run.io, NOW)).toBe(0);
    expect(run.output).toContain('Sei sicuro? Non potrai rientrare! (si/no): ');
    expect(await authenticate(t.appDb, login, passwordIn(run.output))).toMatchObject({ role: 'admin', mustChangePassword: true });
    expect(await resolveSession(t.appDb, session.token, NOW)).toBeNull();
    const audit = await t.ownerDb.selectFrom('audit_log').select(['action', 'actor_type']).where('action', '=', 'admin.emergency_reset').execute();
    expect(audit).toEqual([{ action: 'admin.emergency_reset', actor_type: 'cli' }]);
    const outbox = await t.ownerDb.selectFrom('notification_outbox').select(['channel', 'template']).execute();
    expect(outbox).toEqual([{ channel: 'staff', template: 'staff.admin_emergency_reset' }]);
    expect((await t.ownerDb.selectFrom('users').select('id').where('role', '=', 'admin').execute())).toHaveLength(1);
  });
});

describe('keys:rotate', () => {
  it('ricifra con la chiave attiva solo i dati vecchi; idempotente', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const rotated = createFieldCipher(parseKeyRing(`1:${Buffer.alloc(32, 7).toString('base64')},2:${Buffer.alloc(32, 9).toString('base64')}`), '2');
    expect(await rotateEncryptedFields(t.appDb, rotated, NOW)).toBe(1);
    const row = await t.ownerDb.selectFrom('customers').select('phone_enc').where('user_id', '=', id).executeTakeFirstOrThrow();
    expect(rotated.isCurrent(row.phone_enc ?? '')).toBe(true);
    expect(rotated.decrypt(row.phone_enc ?? '', PHONE_CONTEXT)).toBe('+390000000000');
    expect(() => testCipher.decrypt(row.phone_enc ?? '', PHONE_CONTEXT)).toThrow();
    expect(await rotateEncryptedFields(t.appDb, rotated, NOW)).toBe(0);
  });

  it('non conta le righe cambiate da qualcun altro tra la lettura e la scrittura', async () => {
    const t = db();
    const id = await insertCustomer(t.ownerDb);
    const rotated = createFieldCipher(parseKeyRing(`1:${Buffer.alloc(32, 7).toString('base64')},2:${Buffer.alloc(32, 9).toString('base64')}`), '2');
    const concurrent = rotated.encrypt('+390000000001', PHONE_CONTEXT);
    let interfered = false;
    // Dopo la lettura iniziale, un altro processo riscrive il telefono: l'aggiornamento condizionato non deve toccare nulla.
    const racing = t.appDb.withPlugin({
      transformQuery: (args) => args.node,
      transformResult: async (args) => {
        if (!interfered) {
          interfered = true;
          await t.ownerDb.updateTable('customers').set({ phone_enc: concurrent }).where('user_id', '=', id).execute();
        }
        return args.result;
      },
    });
    expect(await rotateEncryptedFields(racing, rotated, NOW)).toBe(0);
    const row = await t.ownerDb.selectFrom('customers').select('phone_enc').where('user_id', '=', id).executeTakeFirstOrThrow();
    expect(row.phone_enc).toBe(concurrent);
  });
});
