import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';

test('scenario 1: da anonimi il tabellone mostra campi e partite senza dati personali, con link Privacy e senza Registrati', async ({ page }) => {
  const { boardDay, strikeCustomer } = readFixtureData();

  // Il giorno in cui il cliente E2E ha una prenotazione futura (preparata dal global-setup).
  await page.goto(`/?day=${boardDay}`);
  await expect(page.getByRole('heading', { level: 1, name: /^Campi liberi/ })).toBeVisible();
  const board = page.getByRole('region', { name: /^Fasce orarie di / });
  await expect(board).toBeVisible();
  // Gli spazi liberi sono pulsanti con campo e orari (M1, inizi ogni 15 minuti).
  await expect(board.getByRole('button', { name: /: libero dalle \d{2}:\d{2} alle \d{2}:\d{2}$/ }).first()).toBeVisible();
  // La partita del cliente E2E c'è, ma solo come «Prenotato» con l'orario.
  await expect(board.getByTitle(/^Prenotato \d{2}:\d{2}–\d{2}:\d{2}$/).first()).toBeVisible();

  // Il fondo della bacheca ha il link Privacy e, con la registrazione spenta, nessun link Registrati.
  await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Registrati' })).toHaveCount(0);

  const text = await page.locator('body').innerText();
  const html = await page.content();
  for (const personal of [strikeCustomer.firstName, strikeCustomer.lastName, strikeCustomer.email, 'e2e-', '@example.test']) {
    expect(text, `testo della bacheca: «${personal}»`).not.toContain(personal);
    expect(html, `HTML della bacheca: «${personal}»`).not.toContain(personal);
  }
});
