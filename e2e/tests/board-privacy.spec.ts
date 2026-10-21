import type { Locator } from '@playwright/test';
import { readFixtureData } from '../helpers/fixture-data.js';
import { expect, test } from '../helpers/test.js';

test('scenario 1: da anonimi la bacheca mostra campi e fasce senza dati personali', async ({ page }) => {
  const { boardDay, strikeCustomer } = readFixtureData();

  // Il giorno in cui il cliente E2E ha una prenotazione futura (preparata dal global-setup).
  await page.goto(`/?day=${boardDay}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Campi liberi' })).toBeVisible();
  // Sul telefono si vede uno sport alla volta: si cerca quello in cui la fascia del cliente E2E risulta «Prenotato».
  const sports = page.getByRole('group', { name: 'Scegli lo sport' }).getByRole('button');
  await expect(sports.first()).toBeVisible();
  let section: Locator | null = null;
  for (const sport of await sports.all()) {
    await sport.click();
    await expect(sport).toHaveAttribute('aria-pressed', 'true');
    const candidate = page.getByRole('region', { name: (await sport.innerText()).trim(), exact: true });
    await expect(candidate).toBeVisible();
    if ((await candidate.getByText('Prenotato', { exact: true }).count()) > 0) {
      section = candidate;
      break;
    }
  }
  if (!section) throw new Error(`Nessuna fascia «Prenotato» sulla bacheca del ${boardDay}.`);
  // La sezione dello sport: il titolo e le righe con l'orario e lo stato scritto.
  await expect(section.getByRole('heading', { level: 2 })).toBeVisible();
  const rows = section.getByRole('listitem');
  await expect(rows.first()).toHaveText(/^\d{2}:\d{2}/);
  // La fascia del cliente E2E c'è, ma solo come «Prenotato»: niente pulsante e niente nome.
  const booked = rows.filter({ hasText: 'Prenotato' }).first();
  await expect(booked).toBeVisible();
  await expect(booked).toHaveText(/^\d{2}:\d{2}\s*Prenotato$/);
  await expect(booked.getByRole('button')).toHaveCount(0);

  const text = await page.locator('body').innerText();
  const html = await page.content();
  for (const personal of [strikeCustomer.firstName, strikeCustomer.lastName, strikeCustomer.email, 'e2e-', '@example.test']) {
    expect(text, `testo della bacheca: «${personal}»`).not.toContain(personal);
    expect(html, `HTML della bacheca: «${personal}»`).not.toContain(personal);
  }
});
