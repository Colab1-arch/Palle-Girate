import type { Locator, Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { DESKTOP } from '../helpers/devices.js';
import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';
import { logIn } from '../helpers/ui.js';

/**
 * Prima fascia libera della bacheca, giorno per giorno a partire da domani: una fascia di oggi potrebbe iniziare
 * mentre il test è in corso e passare tra le prenotazioni passate.
 */
async function findFreeSlot(page: Page): Promise<Locator> {
  const days = page.getByRole('group', { name: 'Scegli il giorno' }).getByRole('button');
  await expect(days.first()).toBeVisible();
  const count = await days.count();
  for (let index = 1; index < count; index++) {
    await days.nth(index).click();
    await expect(days.nth(index)).toHaveAttribute('aria-pressed', 'true');
    const free = page.getByRole('button', { name: /^Libero: / });
    if ((await free.count()) > 0) return free.first();
  }
  throw new Error('Nessuna fascia libera sulla bacheca nei giorni prenotabili.');
}

test('scenario 2: cliente creato al gabbiotto, primo accesso, privacy, prenotazione, pagamento', async ({ page, browser, baseURL, cspGuard }) => {
  test.setTimeout(120_000);
  const suffix = randomBytes(4).toString('hex');
  const customer = {
    firstName: 'e2e-Giulia',
    lastName: `Percorso-${suffix}`,
    email: `e2e-percorso-${suffix}@example.test`,
    newPassword: `Pg-${randomBytes(12).toString('base64url')}`,
  };
  const fullName = `${customer.firstName} ${customer.lastName}`;
  const { admin } = readFixtureData();

  // L'admin, dal PC (contesto desktop), crea il cliente da «Nuovo cliente».
  const adminContext = await browser.newContext({ ...DESKTOP, baseURL, locale: 'it-IT', timezoneId: 'Europe/Rome' });
  try {
    const desk = await adminContext.newPage();
    cspGuard.watch(desk);
    await logIn(desk, admin.email, admin.password);
    await expect(desk).toHaveURL(/\/gestionale$/);
    await desk.getByRole('navigation', { name: 'Menu del gestionale' }).getByRole('link', { name: 'Nuovo cliente' }).click();
    await desk.getByLabel('Nome', { exact: true }).fill(customer.firstName);
    await desk.getByLabel('Cognome').fill(customer.lastName);
    await desk.getByLabel('Data di nascita').fill('1992-06-14');
    await desk.getByLabel('Email').fill(customer.email);
    await desk.getByLabel('Telefono').fill('+39 333 123 4567');
    await desk.getByRole('button', { name: 'Crea il cliente', exact: true }).click();
    await expect(desk.getByRole('heading', { level: 2, name: 'Cliente creato' })).toBeVisible();

    // Password temporanea e scadenza della tessera, come le legge l'operatore per consegnarle al cliente.
    const temporaryPassword = (await desk.locator('p.font-mono').innerText()).trim();
    expect(temporaryPassword).not.toBe('');
    const validity = (await desk.getByText(/^Tessera valida fino al /).innerText()).trim();
    const validUntil = validity.replace(/^Tessera valida fino al /, '');

    // Il cliente, da mobile: primo accesso con la password temporanea, scelta della nuova password, informativa privacy.
    await logIn(page, customer.email, temporaryPassword);
    await expect(page).toHaveURL(/\/cambia-password$/);
    await page.getByLabel('Password attuale').fill(temporaryPassword);
    await page.getByLabel('Nuova password').fill(customer.newPassword);
    await page.getByRole('button', { name: 'Cambia password', exact: true }).click();
    await expect(page).toHaveURL(/\/area$/);
    await page.getByRole('button', { name: 'Ho letto', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Ho letto', exact: true })).toBeHidden();

    // La scadenza della tessera nella sua area è quella letta dall'operatore.
    await page.getByRole('navigation', { name: 'Le mie sezioni' }).getByRole('button', { name: 'Il mio stato' }).click();
    await expect(page.getByText(`Valida fino al ${validUntil}`, { exact: true })).toBeVisible();

    // Il cliente prenota dalla bacheca una fascia libera e la vede nella sua area.
    await page.getByRole('navigation', { name: 'Menu principale' }).getByRole('link', { name: 'Campi liberi' }).click();
    const slot = await findFreeSlot(page);
    const slotLabel = (await slot.getAttribute('aria-label')) ?? '';
    const parsed = /^Libero: (.+), (\d{2}:\d{2}–\d{2}:\d{2})$/.exec(slotLabel);
    expect(parsed, `etichetta della fascia: «${slotLabel}»`).not.toBeNull();
    const [, court = '', range = ''] = parsed ?? [];
    await slot.click();
    await page.getByRole('dialog', { name: 'Vuoi prenotare questo campo?' }).getByRole('button', { name: 'Sì, prenota' }).click();
    const done = page.getByRole('dialog', { name: 'Prenotazione confermata' });
    await expect(done).toBeVisible();
    await done.getByRole('link', { name: 'Vedi le mie prenotazioni' }).click();
    await expect(page).toHaveURL(/\/area$/);
    const booking = page.getByRole('list', { name: 'Prossime prenotazioni' }).getByRole('listitem').filter({ hasText: court }).filter({ hasText: range });
    await expect(booking).toHaveCount(1);
    await expect(booking).toContainText('Da pagare in reception');

    // L'admin apre la scheda del cliente (ancora sulla schermata «Cliente creato») e registra il pagamento.
    await desk.getByRole('link', { name: 'Apri la scheda' }).click();
    await expect(desk.getByRole('heading', { level: 2, name: fullName })).toBeVisible();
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
    await adminContext.close();
  }
});
