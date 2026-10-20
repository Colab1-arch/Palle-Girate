import { describe, expect, it } from 'vitest';
import { LoginThrottle } from './login-throttle.js';

const T0 = new Date('2026-11-02T10:00:00Z');
const after = (ms: number) => new Date(T0.getTime() + ms);
const MINUTE = 60_000;

describe('LoginThrottle', () => {
  it('5 tentativi della stessa coppia (login, IP) bloccano la coppia per 15 minuti, non altri IP', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 5; i++) expect(throttle.reserve('anna', '10.0.0.1', T0)).toBe(true);
    expect(throttle.reserve('anna', '10.0.0.1', after(MINUTE))).toBe(false);
    expect(throttle.reserve('anna', '10.0.0.2', after(MINUTE))).toBe(true);
    expect(throttle.reserve('anna', '10.0.0.1', after(15 * MINUTE - 1))).toBe(false);
    expect(throttle.reserve('anna', '10.0.0.1', after(15 * MINUTE))).toBe(true);
  });

  it('la finestra si azzera esattamente dopo 15 minuti (>=)', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 4; i++) throttle.reserve('anna', '10.0.0.1', T0);
    // Alla scadenza esatta la finestra è nuova: il quinto errore conta come primo, non come quinto.
    for (let i = 0; i < 4; i++) expect(throttle.reserve('anna', '10.0.0.1', after(15 * MINUTE))).toBe(true);
    expect(throttle.reserve('anna', '10.0.0.1', after(15 * MINUTE))).toBe(true);
    expect(throttle.reserve('anna', '10.0.0.1', after(15 * MINUTE))).toBe(false);
  });

  it('un accesso riuscito azzera la coppia', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 4; i++) throttle.reserve('anna', '10.0.0.1', T0);
    throttle.clear('anna', '10.0.0.1');
    for (let i = 0; i < 5; i++) expect(throttle.reserve('anna', '10.0.0.1', T0)).toBe(true);
    expect(throttle.reserve('anna', '10.0.0.1', T0)).toBe(false);
  });

  it('tetto per login: 50 errori da IP diversi bloccano il login per tutti', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 50; i++) expect(throttle.reserve('anna', `10.0.1.${String(i)}`, T0)).toBe(true);
    // Un IP nuovo e pulito è comunque rifiutato: il login è bloccato per tutti.
    expect(throttle.reserve('anna', '10.0.9.9', after(MINUTE))).toBe(false);
    // Un altro login non è toccato.
    expect(throttle.reserve('bruno', '10.0.9.9', after(MINUTE))).toBe(true);
    expect(throttle.reserve('anna', '10.0.9.9', after(15 * MINUTE))).toBe(true);
  });

  it('il tentativo riuscito non pesa sul tetto del login', () => {
    const throttle = new LoginThrottle();
    for (let i = 0; i < 49; i++) throttle.reserve('anna', `10.0.1.${String(i)}`, T0);
    expect(throttle.reserve('anna', '10.0.9.9', T0)).toBe(true);
    throttle.clear('anna', '10.0.9.9');
    expect(throttle.reserve('anna', '10.0.9.8', T0)).toBe(true);
  });

  it('raffica in parallelo: al massimo 5 tentativi arrivano alla verifica', async () => {
    const throttle = new LoginThrottle();
    let verified = 0;
    const attempt = async () => {
      if (!throttle.reserve('anna', '10.0.0.1', T0)) return;
      // La verifica della password è asincrona: tutte le richieste hanno già prenotato prima che una finisca.
      await Promise.resolve();
      verified += 1;
    };
    await Promise.all(Array.from({ length: 10 }, attempt));
    expect(verified).toBe(5);
  });

  it('l\'espulsione non toglie mai una voce bloccata e preferisce quelle scadute', () => {
    const throttle = new LoginThrottle({ maxEntries: 3 });
    for (let i = 0; i < 5; i++) throttle.reserve('bloccato', '10.0.0.1', after(10 * MINUTE));
    throttle.reserve('vecchio', '10.0.0.1', T0);
    throttle.reserve('altro', '10.0.0.1', after(20 * MINUTE));
    // Quarta voce: 'vecchio' è scaduto (finestra finita), 'bloccato' lo è ancora (fino a T0 + 25 min): si toglie 'vecchio'.
    throttle.reserve('nuovo', '10.0.0.1', after(20 * MINUTE));
    expect(throttle.pairCount).toBe(3);
    expect(throttle.reserve('bloccato', '10.0.0.1', after(21 * MINUTE))).toBe(false);

    const fresh = new LoginThrottle({ maxEntries: 2 });
    for (let i = 0; i < 5; i++) fresh.reserve('bloccato', '10.0.0.1', T0);
    fresh.reserve('a', '10.0.0.1', T0);
    // Supera il massimo con voci tutte valide: viene tolta la meno recente NON bloccata ('a'), mai 'bloccato'.
    fresh.reserve('b', '10.0.0.1', T0);
    expect(fresh.reserve('bloccato', '10.0.0.1', after(MINUTE))).toBe(false);
    expect(fresh.pairCount).toBe(2);
  });

  it('con la mappa piena di blocchi una chiave nuova è rifiutata e non sostituisce nessun blocco', () => {
    const throttle = new LoginThrottle({ maxEntries: 2 });
    for (const login of ['a', 'b']) for (let i = 0; i < 5; i++) throttle.reserve(login, '10.0.0.1', T0);
    expect(throttle.pairCount).toBe(2);
    // Coppia nuova (login nuovo): niente posto e nessun blocco da togliere → rifiutata.
    expect(throttle.reserve('c', '10.0.0.1', after(MINUTE))).toBe(false);
    expect(throttle.pairCount).toBe(2);
    // I blocchi esistenti restano in piedi.
    expect(throttle.reserve('a', '10.0.0.1', after(MINUTE))).toBe(false);
    expect(throttle.reserve('b', '10.0.0.1', after(MINUTE))).toBe(false);
    // Passato il blocco, la mappa torna a far posto.
    expect(throttle.reserve('c', '10.0.0.1', after(15 * MINUTE))).toBe(true);
  });

  it('a mappa piena di blocchi una chiave già presente continua a essere contata', () => {
    const throttle = new LoginThrottle({ maxEntries: 2 });
    for (let i = 0; i < 5; i++) throttle.reserve('a', '10.0.0.1', T0);
    throttle.reserve('b', '10.0.0.1', T0);
    expect(throttle.reserve('b', '10.0.0.1', T0)).toBe(true);
  });
});
