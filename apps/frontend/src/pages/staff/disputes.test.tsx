import { FEATURES } from '@palle/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, rome, TODAY } from '../../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../../test/render';
import { CUSTOMER_ID, staffCustomer, staffDispute } from '../../test/staffFixtures';

type Routes = Parameters<typeof mockApi>[0];

const URL = '/gestionale/richieste';
const SUPPORT = staffDispute({ id: 'd2', type: 'support', message: 'Non riesco a pagare.', booking: null, linkKind: null, waivable: false, createdAt: rome(TODAY, '09:00') });
const WARNING = 'La risposta la legge il cliente. Non scrivere dati personali di altre persone.';

function disputesApi(role: 'admin' | 'reception', open: unknown[], extra: Routes = {}) {
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs(role),
    'GET /api/staff/disputes?status=open': { body: open },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    ...extra,
  });
}

describe('gestionale: richieste dei clienti', () => {
  it('elenca le richieste con data, tipo, cliente, prenotazione e messaggio, e il menu ne dice il numero', async () => {
    disputesApi('admin', [staffDispute(), SUPPORT]);
    renderApp(URL);

    const list = await screen.findByRole('list', { name: 'Richieste dei clienti' });
    const [dispute, support] = within(list).getAllByRole('listitem');
    expect(dispute).toHaveTextContent('Contestazione');
    expect(dispute).toHaveTextContent('lunedì 19 ottobre, 08:30');
    expect(within(dispute as HTMLElement).getByRole('link', { name: 'Mario Rossi' })).toHaveAttribute('href', `/gestionale/clienti/${CUSTOMER_ID}`);
    expect(dispute).toHaveTextContent('Tennis 1, lunedì 19 ottobre, 10:00');
    expect(dispute).toHaveTextContent('Ero in campo, la multa non è giusta.');
    expect(dispute).toHaveTextContent('Aperta');
    expect(support).toHaveTextContent('Richiesta di aiuto');
    expect(support).toHaveTextContent('Non riesco a pagare.');

    const menu = screen.getByRole('navigation', { name: 'Menu del gestionale' });
    await waitFor(() => { expect(within(menu).getByRole('link', { name: /Richieste dei clienti/ })).toHaveTextContent('2'); });
  });

  it('senza richieste aperte lo dice e il menu non mostra numeri', async () => {
    disputesApi('reception', []);
    renderApp(URL);
    expect(await screen.findByText('Non ci sono richieste aperte.')).toBeInTheDocument();
    const menu = screen.getByRole('navigation', { name: 'Menu del gestionale' });
    expect(within(menu).getByRole('link', { name: 'Richieste dei clienti' })).toBeInTheDocument();
  });

  it('«Tutte» mostra anche quelle risolte, con la risposta e senza azioni', async () => {
    const resolved = staffDispute({ id: 'd3', status: 'accepted', resolvedAt: rome(TODAY, '11:00'), resolutionNote: 'Hai ragione, scusaci.' });
    const calls = disputesApi('admin', [staffDispute()], { 'GET /api/staff/disputes?status=all': { body: [staffDispute(), resolved] } });
    const { user } = renderApp(URL);
    await screen.findByRole('list', { name: 'Richieste dei clienti' });
    expect(screen.getByRole('button', { name: 'Aperte' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Tutte' }));
    await waitFor(() => { expect(screen.getAllByRole('listitem')).toHaveLength(2); });
    const item = screen.getAllByRole('listitem')[1];
    expect(item).toHaveTextContent('Accolta');
    expect(item).toHaveTextContent('Hai ragione, scusaci.');
    expect(calls.some((c) => c.path === '/api/staff/disputes?status=all')).toBe(true);
    expect(within(item as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
  });

  it('un cliente cancellato si vede senza errori: messaggio cancellato', async () => {
    disputesApi('admin', [staffDispute({ message: null, customer: { id: CUSTOMER_ID, firstName: 'Cliente cancellato', lastName: '' } })]);
    renderApp(URL);
    const item = await screen.findByRole('listitem');
    expect(item).toHaveTextContent('Cliente cancellato');
    expect(item).toHaveTextContent('Messaggio cancellato');
  });

  it("la reception chiude una richiesta di aiuto con una nota; poi l'elenco e il numero nel menu si aggiornano", async () => {
    let open: unknown[] = [SUPPORT];
    const calls = disputesApi('reception', [], {
      'GET /api/staff/disputes?status=open': () => ({ body: open }),
      'POST /api/staff/disputes/d2/resolve': () => {
        open = [];
        return { body: { waived: null } };
      },
    });
    const { user } = renderApp(URL);
    const menu = await screen.findByRole('navigation', { name: 'Menu del gestionale' });
    await waitFor(() => { expect(within(menu).getByRole('link', { name: /Richieste dei clienti/ })).toHaveTextContent('1'); });

    await user.click(await screen.findByRole('button', { name: /Segna come risolta/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi segnare la richiesta come risolta?' });
    expect(within(dialog).getByText(WARNING)).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nota'), '  Ti abbiamo richiamato.  ');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, segna come risolta' }));

    expect(await screen.findByText('Richiesta risolta.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ outcome: 'closed', note: 'Ti abbiamo richiamato.' });
    expect(await screen.findByText('Non ci sono richieste aperte.')).toBeInTheDocument();
    await waitFor(() => { expect(within(menu).getByRole('link', { name: 'Richieste dei clienti' })).toBeInTheDocument(); });
  });

  it("la reception non può accogliere né respingere: legge che decide l'amministratore", async () => {
    disputesApi('reception', [staffDispute(), SUPPORT]);
    renderApp(URL);
    const [dispute, support] = await screen.findAllByRole('listitem');
    expect(within(dispute as HTMLElement).getByText("La decide l'amministratore")).toBeInTheDocument();
    expect(within(dispute as HTMLElement).queryByRole('button')).not.toBeInTheDocument();
    expect(within(support as HTMLElement).getByRole('button', { name: /Segna come risolta/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accogli|Respingi/ })).not.toBeInTheDocument();
  });

  it("l'admin accoglie e condona: la casella è spuntata e la conferma dice cosa viene condonato", async () => {
    const calls = disputesApi('admin', [staffDispute()], { 'POST /api/staff/disputes/d1/resolve': { body: { waived: 'booking' } } });
    const { user } = renderApp(URL);
    await user.click(await screen.findByRole('button', { name: /Accogli/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi accogliere la contestazione?' });
    expect(within(dialog).getByText(WARNING)).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Condona anche il debito o lo strike collegato' })).toBeChecked();
    expect(within(dialog).getByText('Verrà condonato il debito della prenotazione di lunedì 19 ottobre, 10:00, Tennis 1.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nota'), 'Hai ragione');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, accogli' }));

    expect(await screen.findByText('Contestazione accolta. Il debito è stato condonato.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ outcome: 'accepted', note: 'Hai ragione', waive: true });
  });

  it("l'admin accoglie senza condono: waive false", async () => {
    const calls = disputesApi('admin', [staffDispute()], { 'POST /api/staff/disputes/d1/resolve': { body: { waived: null } } });
    const { user } = renderApp(URL);
    await user.click(await screen.findByRole('button', { name: /Accogli/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi accogliere la contestazione?' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Condona anche il debito o lo strike collegato' }));
    expect(within(dialog).queryByText(/Verrà condonato/)).not.toBeInTheDocument();
    expect(within(dialog).getByText('Non verrà condonato nulla.')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nota'), 'Ok');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, accogli' }));

    expect(await screen.findByText('Contestazione accolta.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ outcome: 'accepted', note: 'Ok', waive: false });
  });

  it("con uno strike collegato la conferma dice che verrà rimosso; se non c'è nulla di condonabile non c'è la casella", async () => {
    const strike = staffDispute({ linkKind: 'strike', booking: null });
    const plain = staffDispute({ id: 'd4', waivable: false, linkKind: 'payment' });
    const calls = disputesApi('admin', [strike, plain], { 'POST /api/staff/disputes/d4/resolve': { body: { waived: null } } });
    const { user } = renderApp(URL);
    const [first, second] = await screen.findAllByRole('listitem');
    await user.click(within(first as HTMLElement).getByRole('button', { name: /Accogli/ }));
    let dialog = await screen.findByRole('dialog', { name: 'Vuoi accogliere la contestazione?' });
    expect(within(dialog).getByText('Verrà rimosso lo strike collegato.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'No, torna indietro' }));

    await user.click(within(second as HTMLElement).getByRole('button', { name: /Accogli/ }));
    dialog = await screen.findByRole('dialog', { name: 'Vuoi accogliere la contestazione?' });
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nota'), 'Va bene');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, accogli' }));
    await screen.findByText('Contestazione accolta.');
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ outcome: 'accepted', note: 'Va bene' });
  });

  it("l'admin respinge con una nota", async () => {
    const calls = disputesApi('admin', [staffDispute()], { 'POST /api/staff/disputes/d1/resolve': { body: { waived: null } } });
    const { user } = renderApp(URL);
    await user.click(await screen.findByRole('button', { name: /Respingi/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi respingere la contestazione?' });
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText('Nota'), 'Il controllo era corretto');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, respingi' }));

    expect(await screen.findByText('Contestazione respinta.')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ outcome: 'rejected', note: 'Il controllo era corretto' });
  });

  it('con la nota vuota non si può confermare e non parte nessuna chiamata', async () => {
    const calls = disputesApi('admin', [staffDispute()]);
    const { user } = renderApp(URL);
    await user.click(await screen.findByRole('button', { name: /Respingi/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi respingere la contestazione?' });
    expect(within(dialog).getByText('Scrivi la nota per continuare.')).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Sì, respingi' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Nota'), '   ');
    await user.click(confirm);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it("un errore dell'API compare in parole semplici dentro la finestra", async () => {
    disputesApi('admin', [staffDispute()], { 'POST /api/staff/disputes/d1/resolve': { status: 409, body: { error: { code: 'INVALID_STATE' } } } });
    const { user } = renderApp(URL);
    await user.click(await screen.findByRole('button', { name: /Respingi/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Nota'), 'No');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, respingi' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).not.toMatch(/INVALID_STATE/);
  });
});

describe('gestionale: scheda cliente con cancellazione', () => {
  const customerUrl = `/gestionale/clienti/${CUSTOMER_ID}`;
  function customerApi(customer: unknown) {
    return mockApi({
      'GET /api/public/features': featuresOn(...FEATURES),
      'GET /api/auth/me': meAs('admin'),
      [`GET /api/staff/customers/${CUSTOMER_ID}`]: { body: customer },
      'GET /api/public/availability?days=15': { body: AVAILABILITY },
    });
  }

  it("deletion_pending: badge con l'importo da saldare", async () => {
    customerApi(staffCustomer({ status: 'deletion_pending', deletionDebtCents: 7200 }));
    renderApp(customerUrl);
    expect(await screen.findByText('Ha chiesto la cancellazione: in attesa del saldo')).toBeInTheDocument();
    expect(screen.getByText(/Da saldare: .*72,00/)).toBeInTheDocument();
  });

  it('anonymized: «Account cancellato» e nessuna azione', async () => {
    customerApi(staffCustomer({ status: 'anonymized', card: null, upcomingBookings: [], pastBookings: [] }));
    renderApp(customerUrl);
    expect(await screen.findByText('Account cancellato')).toBeInTheDocument();
    const page = screen.getByRole('heading', { name: 'Mario Rossi', level: 2 }).parentElement as HTMLElement;
    expect(within(page).queryByRole('button')).not.toBeInTheDocument();
    expect(within(page).queryByRole('link', { name: 'Stampa tessera' })).not.toBeInTheDocument();
  });
});
