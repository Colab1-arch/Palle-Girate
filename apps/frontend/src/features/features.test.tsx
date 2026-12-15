import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { AVAILABILITY, INFO, STATUS_OK, TODAY } from '../test/fixtures';
import { ME_ANONYMOUS, featuresOn, meAs, mockApi, renderApp } from '../test/render';
import { CUSTOMER_ID, staffCustomer } from '../test/staffFixtures';

type Routes = Parameters<typeof mockApi>[0];

function api(me: unknown, features: Routes[string] | undefined, extra: Routes = {}) {
  return mockApi({
    'GET /api/auth/me': me as Routes[string],
    ...(features === undefined ? {} : { 'GET /api/public/features': features }),
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    [`GET /api/staff/agenda?date=${TODAY}`]: { body: [] },
    ...extra,
  });
}

describe('interruttori delle funzioni', () => {
  it('con le funzioni spente /registrati torna alla bacheca e il link «Registrati» non c\'è', async () => {
    api(ME_ANONYMOUS, featuresOn());
    const { router } = renderApp('/registrati');
    expect(await screen.findByRole('heading', { name: 'Campi liberi' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    expect(screen.queryByRole('link', { name: 'Registrati' })).not.toBeInTheDocument();
  });

  it.each(['/gestionale/chiudi-campo', '/gestionale/richieste', '/gestionale/prezzi', '/gestionale/orari', '/gestionale/account'])(
    'da admin con le funzioni spente %s torna alla bacheca',
    async (path) => {
      api(meAs('admin'), featuresOn());
      const { router } = renderApp(path);
      expect(await screen.findByRole('heading', { name: 'Campi liberi' })).toBeInTheDocument();
      expect(router.state.location.pathname).toBe('/');
    },
  );

  it('il menu dell\'admin senza funzioni in più non ha Chiudi campo, Richieste, Prezzi, Orari, Account', async () => {
    api(meAs('admin'), featuresOn());
    renderApp('/gestionale');
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    expect(within(menu).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Agenda', 'Cerca cliente', 'Nuovo cliente', 'Evento speciale', 'Non pagate', 'Rimborsi',
    ]);
  });

  it('con featuresOn(...FEATURES) il menu dell\'admin le mostra tutte, come oggi', async () => {
    api(meAs('admin'), featuresOn(...FEATURES), { 'GET /api/staff/disputes?status=open': { body: [] } });
    renderApp('/gestionale');
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    expect(await within(menu).findByRole('link', { name: 'Account reception' })).toBeInTheDocument();
    expect(within(menu).getAllByRole('link').map((link) => link.textContent)).toEqual([
      'Agenda', 'Cerca cliente', 'Nuovo cliente', 'Evento speciale', 'Chiudi campo', 'Non pagate', 'Rimborsi', 'Richieste dei clienti',
      'Prezzi', 'Orari', 'Account reception',
    ]);
  });

  it('l\'area cliente senza disputes non ha il link all\'assistenza e /area/assistenza torna alla bacheca', async () => {
    api(meAs('customer'), featuresOn(), {
      'GET /api/me/bookings?scope=upcoming': { body: [] },
      'GET /api/me/bookings?scope=past': { body: [] },
      'GET /api/me/status': { body: STATUS_OK },
    });
    const first = renderApp('/area');
    expect(await screen.findByRole('heading', { name: 'Le mie prenotazioni', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Assistenza' })).not.toBeInTheDocument();
    first.router.dispose();
    const second = renderApp('/area/assistenza');
    await screen.findAllByRole('heading', { name: 'Campi liberi' });
    expect(second.router.state.location.pathname).toBe('/');
  });

  it('la scheda cliente senza manual_strikes e card_replacement non ha «Assegna strike» né «Sostituisci tessera»', async () => {
    api(meAs('reception'), featuresOn(), { [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: staffCustomer() } });
    renderApp(`/gestionale/clienti/${CUSTOMER_ID}`);
    expect(await screen.findByRole('heading', { name: 'Mario Rossi', level: 2 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assegna strike' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sostituisci tessera' })).not.toBeInTheDocument();
  });

  it('l\'evento speciale senza customer_special non offre la scelta «Cliente»', async () => {
    api(meAs('reception'), featuresOn());
    renderApp('/gestionale/evento-speciale');
    expect(await screen.findByLabelText('Nome dell\'evento')).toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Un cliente' })).not.toBeInTheDocument();
  });

  it('la bacheca senza facility_info non mostra il testo della struttura, ma prezzi, orari e anticipo sì', async () => {
    api(ME_ANONYMOUS, featuresOn(), { 'GET /api/public/info': { body: { ...INFO, facilityInfo: null } } });
    renderApp('/');
    await screen.findByRole('heading', { name: 'Campi liberi' });
    const info = await screen.findByRole('region', { name: 'Prezzi e informazioni' });
    expect(info).toHaveTextContent(/Tennis 1/);
    expect(info).toHaveTextContent(/12,00/);
    expect(info).toHaveTextContent('Aperto dalle 09:00 alle 22:00.');
    expect(info).toHaveTextContent(/Si può prenotare con un anticipo massimo di/);
    expect(info).not.toHaveTextContent('Le informazioni sulla struttura saranno presto disponibili.');
  });

  it('con browser in tedesco e extra_languages spento la pagina è in inglese e la scelta lingua ha solo Italiano ed English', async () => {
    await i18n.changeLanguage('de');
    api(ME_ANONYMOUS, featuresOn());
    renderApp('/');
    const select = await screen.findByLabelText('Language');
    expect(i18n.resolvedLanguage).toBe('en');
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Italiano', 'English']);
  });

  it('con extra_languages acceso il tedesco resta e le lingue offerte sono quattro', async () => {
    await i18n.changeLanguage('de');
    api(ME_ANONYMOUS, featuresOn('extra_languages'));
    renderApp('/');
    const select = await screen.findByLabelText('Sprache');
    expect(within(select).getAllByRole('option')).toHaveLength(4);
    expect(i18n.resolvedLanguage).toBe('de');
  });

  it('un cliente con profilo in francese vede l\'inglese e nel profilo la lingua selezionata è English', async () => {
    const me = { body: { user: { id: 'u1', role: 'customer', mustChangePassword: false, locale: 'fr' }, csrfToken: 'csrf-1' } };
    api(me, featuresOn(), { 'GET /api/me/status': { body: { ...STATUS_OK, locale: 'fr' } } });
    renderApp('/area?sezione=profile');
    const select = await screen.findByLabelText('Preferred language');
    expect(select).toHaveValue('en');
    expect(i18n.resolvedLanguage).toBe('en');
  });

  it('se /api/public/features fallisce tutto resta spento', async () => {
    api(meAs('admin'), { status: 500, body: { error: { code: 'INTERNAL' } } });
    renderApp('/gestionale');
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    expect(within(menu).getAllByRole('link')).toHaveLength(6);
    expect(screen.queryByRole('link', { name: 'Prezzi' })).not.toBeInTheDocument();
  });

  it('senza la route delle funzioni (404) tutto è spento', async () => {
    api(ME_ANONYMOUS, undefined);
    renderApp('/');
    await screen.findByRole('heading', { name: 'Campi liberi' });
    expect(screen.queryByRole('link', { name: 'Registrati' })).not.toBeInTheDocument();
  });
});
