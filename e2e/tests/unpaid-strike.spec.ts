import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';
import { euro, logIn } from '../helpers/ui.js';

test('scenario 3: la prenotazione finita e non pagata porta uno strike e un debito', async ({ page }) => {
  // Il job di fine fascia del container gira ogni minuto: si aspetta al massimo 90 s, ricaricando la pagina.
  test.setTimeout(150_000);
  const { strikeCustomer } = readFixtureData();
  const price = euro(strikeCustomer.unpaidPriceCents);

  await logIn(page, strikeCustomer.email, strikeCustomer.password);
  await expect(page).toHaveURL(/\/area$/);
  await page.getByRole('navigation', { name: 'Le mie sezioni' }).getByRole('button', { name: 'Il mio stato' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Il mio stato' })).toBeVisible();

  await expect(async () => {
    await page.reload();
    await expect(page.getByText('Strike attivi: 1', { exact: true })).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000, 5_000] });

  await expect(page.getByText(`Da pagare in reception: ${price}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Prenotazioni non pagate: ${price}`, { exact: true })).toBeVisible();

  // Anche nell'elenco delle prenotazioni passate la fascia risulta non pagata.
  await page.getByRole('navigation', { name: 'Le mie sezioni' }).getByRole('button', { name: 'Prenotazioni', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Prenotazioni passate' }).getByRole('listitem')).toContainText(['Non pagata']);
});
