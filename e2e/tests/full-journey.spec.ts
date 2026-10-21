import type { Locator, Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { DESKTOP } from '../helpers/devices.js';
import { RECEPTION_LOGIN, readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';
import { logIn } from '../helpers/ui.js';

/** Etichetta delle righe libere della bacheca: «{sport}, HH:MM: {stato}». */
const FREE_ROW = /^[^,]+, \d{2}:\d{2}: /;

/**
 * Prima fascia libera della bacheca, giorno per giorno a partire da domani: una fascia di oggi potrebbe iniziare
 * mentre il test è in corso e passare tra le prenotazioni passate. Sul telefono si vede uno sport alla volta,
 * quindi per ogni giorno si passano le sezioni degli sport.
 */
async function findFreeSlot(page: Page): Promise<Locator> {
  const days = page.getByRole('group', { name: 'Scegli il giorno' }).getByRole('button');
  await expect(days.first()).toBeVisible();
  const count = await days.count();
  for (let index = 1; index < count; index++) {
    await days.nth(index).click();
    await expect(days.nth(index)).toHaveAttribute('aria-pressed', 'true');
    const sports = page.getByRole('group', { name: 'Scegli lo sport' }).getByRole('button');
    for (const sport of await sports.all()) {
      await sport.click();
      await expect(sport).toHaveAttribute('aria-pressed', 'true');
      const section = page.getByRole('region', { name: (await sport.innerText()).trim(), exact: true });
      await expect(section).toBeVisible();
      const free = section.getByRole('button', { name: FREE_ROW });
      if ((await free.count()) > 0) return free.first();
    }
  }
  throw new Error('Nessuna fascia libera sulla bacheca nei giorni prenotabili.');
}

/** Valore di una voce del riepilogo (`<dl>`) del dialogo, cercata per la sua etichetta. */
async function summaryValue(dialog: Locator, term: string): Promise<string> {
  const value = dialog.locator(`xpath=.//dt[normalize-space()="${term}"]/following-sibling::dd[1]`);
  await expect(value).toHaveCount(1);
  return (await value.innerText()).trim();
}

test('scenario 2: registrazione, attivazione in reception, prenotazione, pagamento', async ({ page, browser, baseURL, cspGuard }) => {
  test.setTimeout(120_000);
  const suffix = randomBytes(4).toString('hex');
  const customer = {
    firstName: 'e2e-Giulia',
    lastName: `Percorso-${suffix}`,
    email: `e2e-percorso-${suffix}@example.test`,
    password: `Pg-${randomBytes(12).toString('base64url')}`,
  };
  const fullName = `${customer.firstName} ${customer.lastName}`;

  // Registrazione da mobile.
  await page.goto('/registrati');
  await page.getByLabel('Nome', { exact: true }).fill(customer.firstName);
  await page.getByLabel('Cognome').fill(customer.lastName);
  await page.getByLabel('Data di nascita').fill('1992-06-14');
  await page.getByLabel('Email').fill(customer.email);
  await page.getByLabel('Telefono').fill('+39 333 123 4567');
  await page.getByLabel('Password', { exact: true }).fill(customer.password);
  await page.getByRole('button', { name: 'Registrati', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Registrazione completata' })).toBeVisible();

  // La reception, dal PC (altro contesto del browser), cerca il cliente e attiva la tessera.
  const reception = await browser.newContext({ ...DESKTOP, baseURL, locale: 'it-IT', timezoneId: 'Europe/Rome' });
  try {
    const desk = await reception.newPage();
    cspGuard.watch(desk);
    await logIn(desk, RECEPTION_LOGIN, readFixtureData().receptionPassword);
    await expect(desk).toHaveURL(/\/gestionale$/);
    await desk.getByRole('navigation', { name: 'Menu del gestionale' }).getByRole('link', { name: 'Cerca cliente' }).click();
    await desk.getByLabel('Nome, email o numero tessera').fill(customer.email);
    await desk.getByRole('button', { name: 'Cerca', exact: true }).click();
    const hit = desk.getByRole('list', { name: 'Risultati della ricerca' }).getByRole('listitem').filter({ hasText: fullName });
    await expect(hit).toHaveCount(1);
    await hit.getByRole('link', { name: 'Apri la scheda' }).click();
    await expect(desk.getByRole('heading', { level: 2, name: fullName })).toBeVisible();
    await expect(desk.getByText('In attesa di attivazione')).toBeVisible();
    await desk.getByRole('button', { name: 'Attiva', exact: true }).click();
    await desk.getByRole('dialog', { name: 'Vuoi attivare la tessera?' }).getByRole('button', { name: 'Sì, attiva' }).click();
    await expect(desk.getByText('Tessera attivata.')).toBeVisible();
    await expect(desk.getByText('Può prenotare.')).toBeVisible();

    // Il cliente prenota da mobile una fascia libera trovata sulla bacheca e la vede nella sua area.
    await logIn(page, customer.email, customer.password);
    await expect(page).toHaveURL(/\/area$/);
    await page.getByRole('navigation', { name: 'Menu principale' }).getByRole('link', { name: 'Campi liberi' }).click();
    const slot = await findFreeSlot(page);
    await slot.click();
    // Il campo lo sceglie l'app: campo e orario si leggono dal riepilogo del dialogo, non dall'etichetta della riga.
    const confirm = page.getByRole('dialog', { name: 'Vuoi prenotare questo campo?' });
    const court = await summaryValue(confirm, 'Campo');
    const range = await summaryValue(confirm, 'Ora');
    expect(range, 'orario del riepilogo').toMatch(/^\d{2}:\d{2}–\d{2}:\d{2}$/);
    await confirm.getByRole('button', { name: 'Sì, prenota' }).click();
    const done = page.getByRole('dialog', { name: 'Prenotazione confermata' });
    await expect(done).toBeVisible();
    await expect(done).toContainText(`${court}, `);
    await expect(done).toContainText(range);
    await done.getByRole('link', { name: 'Vedi le mie prenotazioni' }).click();
    await expect(page).toHaveURL(/\/area$/);
    const booking = page.getByRole('list', { name: 'Prossime prenotazioni' }).getByRole('listitem').filter({ hasText: court }).filter({ hasText: range });
    await expect(booking).toHaveCount(1);
    await expect(booking).toContainText('Da pagare in reception');

    // La reception registra il pagamento.
    await desk.reload();
    const row = desk.getByRole('listitem').filter({ hasText: court }).filter({ hasText: range });
    await row.getByRole('button', { name: /^Incassa: / }).click();
    await desk.getByRole('dialog', { name: 'Vuoi incassare questa prenotazione?' }).getByRole('button', { name: 'Sì, incassa' }).click();
    await expect(desk.getByText('Incasso registrato.')).toBeVisible();

    // Il cliente vede la prenotazione come pagata.
    await page.reload();
    await expect(booking).toContainText('Pagata');
    await expect(booking).not.toContainText('Da pagare in reception');
  } finally {
    await reception.close();
  }
});
