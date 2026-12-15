import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';
import enPublic from '../i18n/locales/en/public.json';
import itPublic from '../i18n/locales/it/public.json';
import { ApiError } from './api';
import { errorMessage } from './errors';

async function italianT() {
  const instance = createInstance();
  await instance.init({ lng: 'it', resources: { it: { public: itPublic } }, defaultNS: 'public', interpolation: { escapeValue: false } });
  return instance.t;
}

async function englishT() {
  const instance = createInstance();
  await instance.init({ lng: 'en', resources: { en: { public: enPublic } }, defaultNS: 'public', interpolation: { escapeValue: false } });
  // Come nell'app (useTranslation): una `t` legata alla sua lingua.
  return instance.getFixedT('en');
}

describe('errorMessage', () => {
  it("OPEN_DEBT inserisce nel testo l'importo preso da details.openDebtCents", async () => {
    const t = await italianT();
    const error = new ApiError(409, 'OPEN_DEBT', { openDebtCents: 1800 });
    expect(errorMessage(t, error)).toBe("Non puoi cancellare l'account: hai 18,00\u00a0€ da pagare al gabbiotto.");
  });

  it("OPEN_DEBT in inglese: l'importo è scritto all'inglese («€18.00»)", async () => {
    const t = await englishT();
    const error = new ApiError(409, 'OPEN_DEBT', { openDebtCents: 1800 });
    expect(errorMessage(t, error)).toBe("You can't delete your account: you owe €18.00, to pay at the desk.");
  });

  it('un codice senza testo ricade sul messaggio generico', async () => {
    const t = await italianT();
    expect(errorMessage(t, new ApiError(500, 'NON_ESISTE'))).toBe(itPublic.errors.UNKNOWN);
  });
});
