import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';
import { euro, logIn } from '../helpers/ui.js';

test('scenario 3: la prenotazione finita e non pagata porta uno strike e un debito', async ({ page }) => {
  // Il job di fine fascia del container gira ogni minuto: si aspetta al massimo 90 s, ricaricando la pagina.
  test.setTimeout(150_000);
  const { strikeCustomer } = readFixtureData();
  const price = euro(strikeCustomer.unpaidPriceCents);

  await logIn(page, strikeCustomer.email, strikeCustomer.password);
  // Il socio parte dai campi liberi (punto 7); tessera, strike e debito stanno in «Le mie prenotazioni».
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('navigation', { name: 'Menu principale' }).getByRole('link', { name: 'Le mie prenotazioni' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Le mie prenotazioni' })).toBeVisible();

  await expect(async () => {
    await page.reload();
    await expect(page.getByText('1 strike su 2: al secondo la tessera si blocca.', { exact: true })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000, 5_000] });

  await expect(page.getByText(`Prenotazioni non pagate: ${price}`, { exact: true })).toBeVisible();

  // Anche nell'elenco delle prenotazioni passate la partita risulta non pagata.
  await expect(page.getByRole('list', { name: 'Prenotazioni passate' }).getByRole('listitem')).toContainText(['Non pagata']);
});
