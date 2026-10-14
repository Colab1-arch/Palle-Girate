import { sql } from 'kysely';
import pg from 'pg';
import { afterEach, describe, expect, inject, it, vi } from 'vitest';
import { useTestDatabase } from '../../test/helpers/db.js';
import { insertBookingRow, insertCustomer, makeCtx, rome } from '../../test/helpers/fixtures.js';
import { endOfSlotJob, JOBS_LOCK_KEY, runJobsOnce, startScheduler, type Job, type JobLogger } from './scheduler.js';

const db = useTestDatabase();

interface Recorder extends JobLogger {
  infos: { obj: object; msg: string }[];
  warns: { obj: object; msg: string }[];
  errors: { obj: object; msg: string }[];
}

function recorder(): Recorder {
  const r: Recorder = {
    infos: [],
    warns: [],
    errors: [],
    info: (obj, msg) => { r.infos.push({ obj, msg }); },
    warn: (obj, msg) => { r.warns.push({ obj, msg }); },
    error: (obj, msg) => { r.errors.push({ obj, msg }); },
  };
  return r;
}

/** Un client separato (altra connessione) sullo stesso database di test. */
async function otherClient(databaseName: string): Promise<pg.Client> {
  const cfg = inject('pg');
  const client = new pg.Client({ host: cfg.host, port: cfg.port, user: cfg.ownerUser, password: cfg.ownerPassword, database: databaseName });
  await client.connect();
  return client;
}

async function tryLock(client: pg.Client): Promise<boolean> {
  const res = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1::bigint) AS locked', [JOBS_LOCK_KEY.toString()]);
  return res.rows[0]?.locked ?? false;
}

function countingJob(name = 'conta'): Job & { calls: number } {
  const job = { name, calls: 0, run: () => { job.calls += 1; return Promise.resolve({}); } };
  return job;
}

describe('runJobsOnce', () => {
  it("con il lock già preso da un'altra connessione salta il giro e non esegue i job", async () => {
    const t = db();
    const other = await otherClient(t.name);
    try {
      expect(await tryLock(other)).toBe(true);
      const job = countingJob();
      expect(await runJobsOnce(makeCtx(t.appDb, new Date()), [job], recorder())).toEqual({ ran: false });
      expect(job.calls).toBe(0);
    } finally {
      await other.end();
    }
  });

  it('dopo il giro il lock è rilasciato', async () => {
    const t = db();
    const job = countingJob();
    expect(await runJobsOnce(makeCtx(t.appDb, new Date()), [job], recorder())).toEqual({ ran: true });
    expect(job.calls).toBe(1);
    const other = await otherClient(t.name);
    try {
      expect(await tryLock(other)).toBe(true);
    } finally {
      await other.end();
    }
  });

  it("il lock si rilascia anche se un job lancia; l'errore è registrato e il job successivo gira", async () => {
    const t = db();
    const log = recorder();
    const boom = new Error('boom');
    const failing: Job = { name: 'rotto', run: () => Promise.reject(boom) };
    const next = countingJob('successivo');
    expect(await runJobsOnce(makeCtx(t.appDb, new Date()), [failing, next], log)).toEqual({ ran: true });
    expect(log.errors).toEqual([{ obj: { job: 'rotto', err: boom }, msg: 'Job fallito' }]);
    expect(next.calls).toBe(1);
    const other = await otherClient(t.name);
    try {
      expect(await tryLock(other)).toBe(true);
    } finally {
      await other.end();
    }
  });

  it('se il rilascio del lock restituisce false lo registra a livello error', async () => {
    const t = db();
    const log = recorder();
    const ctx = makeCtx(t.appDb, new Date());
    let captured: unknown;
    const realConnection = ctx.db.connection.bind(ctx.db);
    ctx.db.connection = (() => {
      const real = realConnection();
      return { execute: (cb: (conn: never) => Promise<unknown>) => real.execute((conn) => { captured = conn; return cb(conn as never); }) };
    }) as unknown as typeof ctx.db.connection;
    // Il job libera da solo il lock di sessione: al rilascio finale pg_advisory_unlock risponde false.
    const releasing: Job = { name: 'libera', run: async () => { await sql`SELECT pg_advisory_unlock_all()`.execute(captured as never); return {}; } };
    expect(await runJobsOnce(ctx, [releasing], log)).toEqual({ ran: true });
    expect(log.errors).toEqual([{ obj: {}, msg: 'Il lock dei job non era più preso al momento del rilascio' }]);
  });

  it("registra a livello info solo se c'è qualcosa e a livello error ogni fallimento", async () => {
    const t = db();
    const quiet = recorder();
    await runJobsOnce(makeCtx(t.appDb, new Date()), [{ name: 'vuoto', run: () => Promise.resolve({ strikesAssigned: 0, failures: [] }) }], quiet);
    expect(quiet.infos).toEqual([]);
    expect(quiet.errors).toEqual([]);

    const busy = recorder();
    const failure = { bookingId: 'b1', error: 'x' };
    await runJobsOnce(makeCtx(t.appDb, new Date()), [{ name: 'attivo', run: () => Promise.resolve({ strikesAssigned: 2, failures: [failure] }) }], busy);
    expect(busy.infos).toHaveLength(1);
    expect(busy.errors).toEqual([{ obj: { job: 'attivo', failure }, msg: 'Elaborazione fallita' }]);
  });

  it('recupero degli arretrati: tre prenotazioni di giorni diversi, un giro assegna 3 strike, il secondo 0', async () => {
    const t = db();
    const customerId = await insertCustomer(t.ownerDb);
    for (const day of ['2026-10-30', '2026-10-31', '2026-11-01']) {
      await insertBookingRow(t.ownerDb, { customerId, startsAt: rome(`${day}T18:00`) });
    }
    const ctx = makeCtx(t.appDb, rome('2026-11-03T09:00'));
    const first = recorder();
    expect(await runJobsOnce(ctx, [endOfSlotJob], first)).toEqual({ ran: true });
    expect(await t.ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(3);
    expect(first.infos).toHaveLength(1);
    expect(first.infos[0]?.obj).toMatchObject({ job: 'end-of-slot', result: { strikesAssigned: 3 } });

    const second = recorder();
    await runJobsOnce(ctx, [endOfSlotJob], second);
    expect(await t.ownerDb.selectFrom('strikes').select('id').execute()).toHaveLength(3);
    expect(second.infos).toEqual([]);
  });
});

describe('startScheduler', () => {
  const schedulers: { stop(): Promise<void> }[] = [];

  /** Avvia uno scheduler e lo ricorda: afterEach lo ferma prima che il database di test venga smantellato. */
  function start(opts: Parameters<typeof startScheduler>[0]): ReturnType<typeof startScheduler> {
    const scheduler = startScheduler(opts);
    schedulers.push(scheduler);
    return scheduler;
  }

  afterEach(async () => {
    vi.useRealTimers();
    for (const scheduler of schedulers.splice(0)) await scheduler.stop();
  });

  /**
   * Aspetta con il timer reale (setTimeout non è simulato) che la condizione diventi vera, fino a una scadenza.
   * Con tickMs, a ogni controllo fa avanzare anche il timer simulato: se un tick è stato saltato perché il giro
   * precedente non era ancora chiuso (a job già finito), il successivo lo recupera.
   */
  async function until(condition: () => boolean, opts: { tickMs?: number; timeoutMs?: number } = {}): Promise<void> {
    const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
    while (!condition() && Date.now() < deadline) {
      if (opts.tickMs !== undefined) await vi.advanceTimersByTimeAsync(opts.tickMs);
      await new Promise((resolve) => { setTimeout(resolve, 10); });
    }
    expect(condition()).toBe(true);
  }

  const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });

  it('esegue subito un giro, un altro dopo intervalMs e nessuno dopo stop()', async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const job = countingJob();
    const scheduler = start({ ctx: makeCtx(t.appDb, new Date()), jobs: [job], log: recorder(), intervalMs: 1000 });
    await until(() => job.calls >= 1);
    await until(() => job.calls >= 2, { tickMs: 1000 });
    await scheduler.stop();
    const after = job.calls;
    await vi.advanceTimersByTimeAsync(5000);
    await pause(50);
    expect(job.calls).toBe(after);
  });

  it('non sovrappone i giri: con un giro lento i tick successivi si saltano', async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = 0;
    const slow: Job = { name: 'lento', run: async () => { started += 1; await gate; return {}; } };
    const scheduler = start({ ctx: makeCtx(t.appDb, new Date()), jobs: [slow], log: recorder(), intervalMs: 1000 });
    await until(() => started === 1);
    await vi.advanceTimersByTimeAsync(5000);
    await pause(50);
    expect(started).toBe(1);
    release();
    await until(() => started >= 2, { tickMs: 1000 });
    await scheduler.stop();
  });

  it('stop() attende il giro in corso', async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let started = 0;
    let finished = false;
    const slow: Job = { name: 'lento', run: async () => { started += 1; await gate; finished = true; return {}; } };
    const scheduler = start({ ctx: makeCtx(t.appDb, new Date()), jobs: [slow], log: recorder(), intervalMs: 1000 });
    await until(() => started === 1);
    let stopped = false;
    const stopping = scheduler.stop().then(() => { stopped = true; });
    await pause(50);
    expect(stopped).toBe(false);
    release();
    await stopping;
    expect(finished).toBe(true);
    expect(stopped).toBe(true);
  });

  it('un errore nel giro (database non raggiungibile) è registrato e non ferma lo scheduler', async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const log = recorder();
    const job = countingJob();
    const ctx = makeCtx(t.appDb, new Date());
    let fail = true;
    const realConnection = ctx.db.connection.bind(ctx.db);
    ctx.db.connection = (() => {
      if (fail) throw new Error('db giù');
      return realConnection();
    });
    const scheduler = start({ ctx, jobs: [job], log, intervalMs: 1000 });
    await until(() => log.errors.length === 1);
    expect(log.errors[0]?.msg).toBe('Giro dei job fallito');
    fail = false;
    await until(() => job.calls >= 1, { tickMs: 1000 });
    await scheduler.stop();
  });

  it("il timer dell'intervallo non tiene vivo il processo (unref)", async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const spy = vi.spyOn(globalThis, 'setInterval');
    start({ ctx: makeCtx(t.appDb, new Date()), jobs: [countingJob()], log: recorder(), intervalMs: 1000 });
    const timer = spy.mock.results[0]?.value as { hasRef(): boolean };
    expect(timer.hasRef()).toBe(false);
    spy.mockRestore();
  });

  it('dopo 5 giri saltati di fila registra un solo avviso; un giro eseguito azzera il conteggio', async () => {
    const t = db();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const log = recorder();
    const job = countingJob();
    const holder = await otherClient(t.name);
    let holderOpen = true;
    try {
      expect(await tryLock(holder)).toBe(true);
      start({ ctx: makeCtx(t.appDb, new Date()), jobs: [job], log, intervalMs: 1000 });
      await until(() => log.warns.length === 1, { tickMs: 1000 });
      expect(log.warns[0]?.msg).toBe("I giri dei job vengono saltati da 5 volte di fila: lock preso da un'altra istanza?");
      for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(1000);
      await pause(100);
      expect(log.warns).toHaveLength(1);
      expect(job.calls).toBe(0);

      // Il lock si libera: un giro gira e azzera il conteggio.
      await holder.end();
      holderOpen = false;
      await until(() => job.calls >= 1, { tickMs: 1000 });
      const holder2 = await otherClient(t.name);
      try {
        // Il giro può ancora tenere il lock per un attimo (calls sale dentro il job): si riprova finché si libera.
        let locked = false;
        for (let i = 0; i < 1000 && !locked; i++) {
          locked = await tryLock(holder2);
          if (!locked) await pause(10);
        }
        expect(locked).toBe(true);
        await until(() => log.warns.length === 2, { tickMs: 1000 });
      } finally {
        await holder2.end();
      }
    } finally {
      if (holderOpen) await holder.end();
    }
  });
});
