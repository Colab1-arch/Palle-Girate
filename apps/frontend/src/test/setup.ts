import '@testing-library/jest-dom/vitest';
import { cleanup, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, vi } from 'vitest';
import i18n from '../i18n';
import { setCsrfToken } from '../lib/api';
import { rome, TODAY } from './fixtures';

/**
 * Riscaldamento, una volta per file: la prima query per ruolo paga l'avvio di `getComputedStyle` di jsdom e del calcolo
 * dei nomi accessibili: circa 250 ms nella suite completa e oltre 1 s con la macchina carica, contro pochi ms dopo.
 * Senza questo passaggio quel costo cade dentro il primo `findBy*` del file, che ha solo 1 s per aspettare anche le
 * risposte simulate e i rendering: così falliva a caso il primo test di `delete-account.test.tsx`.
 */
beforeAll(() => {
  const probe = document.createElement('div');
  probe.innerHTML =
    '<nav aria-label="n"><a href="/">a</a></nav><h2>t</h2><label>c<input type="text"></label><button type="button">b</button><div role="dialog" aria-label="d"></div>';
  document.body.append(probe);
  const view = within(probe);
  for (const role of ['navigation', 'link', 'heading', 'textbox', 'button', 'dialog']) view.queryAllByRole(role, { name: /./ });
  probe.remove();
});

beforeEach(async () => {
  // Orologio fisso coerente con TODAY: si finge solo Date, così i timer reali (attese di Testing Library e user-event) continuano a scorrere.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(rome(TODAY, '12:00')) });
  await i18n.changeLanguage('it');
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  setCsrfToken(null);
  localStorage.clear();
});
