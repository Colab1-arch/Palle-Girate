const MAX_FAILURES_PER_PAIR = 5;
const MAX_FAILURES_PER_LOGIN = 50;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_ENTRIES = 10_000;

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

const isLockedAt = (entry: Entry, t: number): boolean => entry.lockedUntil > t;

/** Una voce scaduta (finestra finita o blocco terminato) non porta più alcuna informazione utile. */
const isExpiredAt = (entry: Entry, t: number): boolean => !isLockedAt(entry, t) && (entry.lockedUntil > 0 || t - entry.windowStart >= WINDOW_MS);

/**
 * Contatore di tentativi per chiave, con finestra scorrevole, blocco temporaneo ed espulsione che non tocca i blocchi attivi.
 * A mappa piena una chiave nuova entra solo se si riesce a far posto; altrimenti viene rifiutata (fail-closed per le chiavi nuove).
 */
class AttemptCounter {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly limit: number, private readonly maxEntries: number) {}

  isLocked(key: string, t: number): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && isLockedAt(entry, t);
  }

  /**
   * Garantisce che `count(key)` possa inserire la chiave senza superare il tetto: una chiave già presente (e non scaduta)
   * basta a se stessa; altrimenti, se la mappa è piena, si toglie una voce scaduta o la meno recente non bloccata.
   * false se la mappa è piena di blocchi attivi: la chiave nuova non entra e non toglie nessun blocco.
   */
  makeRoom(key: string, t: number): boolean {
    const entry = this.entries.get(key);
    if (entry && !isExpiredAt(entry, t)) return true;
    if (this.entries.size < this.maxEntries) return true;
    return this.evict(t);
  }

  /** Conta un tentativo (da chiamare prima della verifica, dopo `makeRoom`). Raggiunto il limite, la chiave si blocca per i tentativi successivi. */
  count(key: string, t: number): void {
    let entry = this.entries.get(key);
    if (!entry || isExpiredAt(entry, t)) entry = { failures: 0, windowStart: t, lockedUntil: 0 };
    entry.failures += 1;
    if (entry.failures >= this.limit) entry.lockedUntil = t + LOCK_MS;
    this.entries.delete(key);
    this.entries.set(key, entry);
  }

  /** Toglie un tentativo contato (usato quando si scopre che era un accesso riuscito). */
  uncount(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.failures = Math.max(0, entry.failures - 1);
    // Se era proprio questo tentativo a far scattare il blocco, l'accesso riuscito lo toglie.
    if (entry.failures < this.limit) entry.lockedUntil = 0;
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  get size(): number {
    return this.entries.size;
  }

  /** Prima le voci scadute, poi la meno recente non bloccata; se sono tutte bloccate non si toglie nulla (false). */
  private evict(t: number): boolean {
    let candidate: string | undefined;
    for (const [key, entry] of this.entries) {
      if (isLockedAt(entry, t)) continue;
      if (isExpiredAt(entry, t)) {
        this.entries.delete(key);
        return true;
      }
      candidate ??= key;
    }
    if (candidate === undefined) return false;
    this.entries.delete(candidate);
    return true;
  }
}

export interface LoginThrottleOptions {
  maxEntries?: number;
}

/**
 * Blocco temporaneo dei tentativi di login (in memoria: un solo processo backend).
 * I tentativi si contano per coppia (login, IP): chi sbaglia da un indirizzo non blocca lo stesso account da un altro.
 * In più c'è un tetto per login su tutti gli IP, contro chi prova password da molti indirizzi.
 * Mai permanente. Il tentativo si conta PRIMA di verificare la password, così una raffica in parallelo non supera il limite.
 */
export class LoginThrottle {
  private readonly pairs: AttemptCounter;
  private readonly logins: AttemptCounter;

  constructor(options: LoginThrottleOptions = {}) {
    const maxEntries = options.maxEntries ?? MAX_ENTRIES;
    this.pairs = new AttemptCounter(MAX_FAILURES_PER_PAIR, maxEntries);
    this.logins = new AttemptCounter(MAX_FAILURES_PER_LOGIN, maxEntries);
  }

  /**
   * true se il tentativo può proseguire alla verifica della password (e viene contato); false se la coppia o il login sono
   * bloccati, o se la mappa è piena di blocchi attivi e la chiave è nuova (fail-closed: meglio rifiutare un nuovo
   * tentativo che far saltare un blocco esistente).
   */
  reserve(login: string, ip: string, now: Date): boolean {
    const t = now.getTime();
    const pairKey = `${login}\u0000${ip}`;
    if (this.pairs.isLocked(pairKey, t) || this.logins.isLocked(login, t)) return false;
    // Prima si fa posto in entrambe le mappe, poi si conta: un rifiuto non lascia tentativi contati a metà.
    if (!this.pairs.makeRoom(pairKey, t) || !this.logins.makeRoom(login, t)) return false;
    this.pairs.count(pairKey, t);
    this.logins.count(login, t);
    return true;
  }

  /** Accesso riuscito: la coppia riparte da zero e il tentativo riuscito non pesa sul tetto del login. */
  clear(login: string, ip: string): void {
    this.pairs.delete(`${login}\u0000${ip}`);
    this.logins.uncount(login);
  }

  /** Solo per i test. */
  get pairCount(): number {
    return this.pairs.size;
  }
}
