const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60_000;
const LOCK_MS = 15 * 60_000;
const MAX_ENTRIES = 10_000;

interface Entry {
  failures: number;
  windowStart: number;
  lockedUntil: number;
}

/**
 * Blocco temporaneo per account dopo troppi errori di login (in memoria: un solo processo backend).
 * Mai permanente, per non permettere a chiunque di bloccare gli account altrui.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  isLocked(key: string, now: Date): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && entry.lockedUntil > now.getTime();
  }

  recordFailure(key: string, now: Date): void {
    const t = now.getTime();
    let entry = this.entries.get(key);
    if (!entry || t - entry.windowStart > WINDOW_MS) entry = { failures: 0, windowStart: t, lockedUntil: 0 };
    entry.failures += 1;
    if (entry.failures >= MAX_FAILURES) entry.lockedUntil = t + LOCK_MS;
    this.entries.delete(key);
    this.entries.set(key, entry);
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  reset(key: string): void {
    this.entries.delete(key);
  }
}
