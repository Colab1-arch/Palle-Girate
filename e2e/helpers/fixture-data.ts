import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Dati preparati dal global-setup per i test. Contengono password: il file sta in e2e/.auth/, ignorato da git,
 * e viene riscritto a ogni esecuzione.
 */
export const FIXTURE_DATA_PATH = fileURLToPath(new URL('../.auth/fixture-data.json', import.meta.url));

export interface FixtureCustomer {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
}

export interface FixtureData {
  /** Credenziali dell'amministratore (da E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD): è l'unico account del gestionale. */
  admin: { email: string; password: string };
  /** Cliente dello scenario 3: ha una prenotazione già finita e non pagata e una prenotazione futura. */
  strikeCustomer: FixtureCustomer & { unpaidPriceCents: number };
  /** Giorno (YYYY-MM-DD, ora di Roma) della prenotazione futura del cliente E2E, visibile sulla bacheca come «Prenotato». */
  boardDay: string;
}

export function readFixtureData(): FixtureData {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- percorso costante del file preparato dal global-setup
  return JSON.parse(readFileSync(FIXTURE_DATA_PATH, 'utf8')) as FixtureData;
}
