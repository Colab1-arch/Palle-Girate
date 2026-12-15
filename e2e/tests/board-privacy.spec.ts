import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';

test('scenario 1: da anonimi la bacheca mostra campi e fasce senza dati personali, con link Privacy e senza Registrati', async ({ page }) => {
  const { boardDay, strikeCustomer } = readFixtureData();

  // Il giorno in cui il cliente E2E ha una prenotazione futura (preparata dal global-setup).
  await page.goto(`/?day=${boardDay}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Campi liberi' })).toBeVisible();
  const table = page.getByRole('table');
  await expect(table.getByRole('columnheader', { name: 'Orario' })).toBeVisible();
  // Campi (colonne oltre quella degli orari) e fasce (righe con l'orario).
  await expect(table.getByRole('columnheader')).not.toHaveCount(1);
  await expect(table.getByRole('rowheader').first()).toHaveText(/^\d{2}:\d{2}$/);
  // La fascia del cliente E2E c'è, ma solo come «Prenotato».
  await expect(table.getByText('Prenotato', { exact: true }).first()).toBeVisible();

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
