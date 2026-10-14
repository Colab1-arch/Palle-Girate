import { sql } from 'kysely';
import type { ServiceContext } from '../domain/context.js';
import { processEndedSlots } from '../modules/strikes/end-of-slot.js';

export interface Job {
  name: string;
  run(ctx: ServiceContext): Promise<Record<string, unknown>>;
}

export interface JobLogger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
  error(obj: object, msg: string): void;
}

/**
 * Chiave dell'advisory lock di sessione che garantisce un solo giro di job alla volta tra tutte le istanze
 * del backend collegate allo stesso database. Costante fissa (ASCII di "PALLEGIR"): non va cambiata tra
 * versioni, altrimenti due istanze di versioni diverse non si escluderebbero a vicenda.
 */
export const JOBS_LOCK_KEY = 0x50414c4c45474952n;

/** Intervallo predefinito tra due giri. */
export const DEFAULT_INTERVAL_MS = 60_000;

/** Dopo quanti giri saltati di fila (lock sempre preso altrove) lo scheduler lo segnala una volta a livello warn. */
export const SKIPPED_ROUNDS_WARNING = 5;

/** Job di fine fascia (spec §6.6): assegna gli strike alle prenotazioni finite e non pagate. */
export const endOfSlotJob: Job = {
  name: 'end-of-slot',
  run: async (ctx) => ({ ...(await processEndedSlots(ctx)) }),
};

/** C'è qualcosa da riportare? Numeri maggiori di zero o liste non vuote. */
function hasActivity(result: Record<string, unknown>): boolean {
  return Object.values(result).some((v) => (typeof v === 'number' ? v > 0 : Array.isArray(v) && v.length > 0));
}

/** Registra l'esito di un job: ogni fallimento a livello error, il riepilogo a livello info solo se c'è qualcosa. */
function logResult(log: JobLogger, jobName: string, result: Record<string, unknown>): void {
  const failures: unknown = result.failures;
  if (Array.isArray(failures)) {
    for (const failure of failures as unknown[]) log.error({ job: jobName, failure }, 'Elaborazione fallita');
  }
  if (hasActivity(result)) log.info({ job: jobName, result }, 'Giro dei job concluso');
}

/**
 * Un giro: prende pg_try_advisory_lock(JOBS_LOCK_KEY) su UNA connessione dedicata (il lock di sessione vive
 * quanto la connessione), esegue i job in ordine e rilascia il lock in finally. Se il lock è già preso da
 * un'altra istanza il giro viene saltato. Un job che lancia viene registrato e non ferma gli altri.
 */
export async function runJobsOnce(ctx: ServiceContext, jobs: Job[], log: JobLogger): Promise<{ ran: boolean }> {
  return ctx.db.connection().execute(async (conn) => {
    const key = JOBS_LOCK_KEY.toString();
    const { rows } = await sql<{ locked: boolean }>`SELECT pg_try_advisory_lock(CAST(${key} AS bigint)) AS locked`.execute(conn);
    if (!rows[0]?.locked) return { ran: false };
    try {
      for (const job of jobs) {
        try {
          logResult(log, job.name, await job.run(ctx));
        } catch (error) {
          log.error({ job: job.name, err: error }, 'Job fallito');
        }
      }
    } finally {
      try {
        const unlocked = await sql<{ unlocked: boolean }>`SELECT pg_advisory_unlock(CAST(${key} AS bigint)) AS unlocked`.execute(conn);
        // false = il lock non era più nostro (es. connessione ricreata a metà giro): due istanze potrebbero essersi sovrapposte.
        if (!unlocked.rows[0]?.unlocked) log.error({}, 'Il lock dei job non era più preso al momento del rilascio');
      } catch (error) {
        // Se la connessione è rotta il lock cade comunque con la sessione.
        log.error({ err: error }, 'Rilascio del lock dei job non riuscito');
      }
    }
    return { ran: true };
  });
}

/**
 * Primo giro subito, poi ogni intervalMs. Mai due giri sovrapposti nello stesso processo: se il precedente
 * è ancora in corso il tick si salta. stop() ferma il timer e attende il giro in corso.
 */
export function startScheduler(opts: { ctx: ServiceContext; jobs: Job[]; log: JobLogger; intervalMs?: number }): { stop(): Promise<void> } {
  const { ctx, jobs, log } = opts;
  let current: Promise<void> | undefined;
  let stopped = false;
  let skippedInARow = 0;

  const tick = (): void => {
    if (stopped || current) return;
    current = runJobsOnce(ctx, jobs, log)
      .then(({ ran }) => {
        if (ran) {
          skippedInARow = 0;
        } else {
          skippedInARow += 1;
          if (skippedInARow === SKIPPED_ROUNDS_WARNING) {
            log.warn({ skipped: skippedInARow }, `I giri dei job vengono saltati da ${SKIPPED_ROUNDS_WARNING} volte di fila: lock preso da un'altra istanza?`);
          }
        }
      })
      .catch((error: unknown) => { log.error({ err: error }, 'Giro dei job fallito'); })
      .finally(() => { current = undefined; });
  };

  tick();
  const timer = setInterval(tick, opts.intervalMs ?? DEFAULT_INTERVAL_MS);
  // Il server in ascolto tiene vivo il processo; il timer da solo non deve impedirne l'uscita.
  timer.unref();

  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await current;
    },
  };
}
