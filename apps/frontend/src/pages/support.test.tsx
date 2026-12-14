import { FEATURES } from '@palle/shared';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { bookingView, rome, STATUS_OK, TOMORROW } from '../test/fixtures';
import { meAs, featuresOn, mockApi, renderApp } from '../test/render';

const BOOKING_ID = '0b1f3c5e-1111-4222-8333-444455556666';
const PAST_ID = '0b1f3c5e-2222-4222-8333-444455556666';

function dispute(overrides: Record<string, unknown> = {}) {
  return {
    id: 'd1',
    type: 'dispute',
    status: 'open',
    message: 'Ho pagato ma risulto non in regola.',
    createdAt: rome(TOMORROW, '09:00'),
    resolvedAt: null,
    resolutionNote: null,
    booking: null,
    ...overrides,
  };
}

function supportApi(disputes: unknown[] = [], extra: Parameters<typeof mockApi>[0] = {}) {
  let current = disputes;
  return mockApi({
    'GET /api/public/features': featuresOn(...FEATURES),
    'GET /api/auth/me': meAs('customer'),
    'GET /api/me/status': { body: STATUS_OK },
    'GET /api/me/bookings?scope=upcoming': { body: [bookingView({ id: BOOKING_ID })] },
    'GET /api/me/bookings?scope=past': {
      body: [bookingView({ id: PAST_ID, courtName: 'Calcio 1', startsAt: rome('2026-10-10', '18:00'), endsAt: rome('2026-10-10', '19:30') })],
    },
    'GET /api/me/disputes': () => ({ body: current }),
    'POST /api/me/disputes': ({ body }) => {
      const sent = body as { type: string; message: string };
      current = [dispute({ id: 'd-new', type: sent.type, message: sent.message }), ...current];
      return { status: 201, body: { disputeId: 'd-new' } };
    },
    ...extra,
  });
}

const RECEIVED = 'Abbiamo ricevuto la tua richiesta. La reception ti risponderà qui.';

describe('assistenza', () => {
  it("è raggiungibile dall'area cliente", async () => {
    supportApi();
    const { user } = renderApp('/area');
    await user.click(await screen.findByRole('link', { name: 'Assistenza' }));
    expect(await screen.findByRole('heading', { name: 'Assistenza', level: 1 })).toBeInTheDocument();
  });

  it('invia una richiesta di aiuto senza prenotazione collegata: il corpo non contiene bookingId', async () => {
    const calls = supportApi();
    const { user } = renderApp('/area/assistenza');
    await user.click(await screen.findByRole('radio', { name: 'Ho bisogno di aiuto' }));
    await user.type(screen.getByLabelText('Il tuo messaggio'), 'Non trovo la mia tessera.');
    expect(screen.getByLabelText('Riguarda la prenotazione…')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Invia' }));

    expect(await screen.findByText(RECEIVED)).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/disputes');
    expect(post?.body).toEqual({ type: 'support', message: 'Non trovo la mia tessera.' });
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    // L'elenco si aggiorna e il modulo si svuota.
    const list = await screen.findByRole('list', { name: 'Le tue richieste' });
    expect(within(list).getByText('Non trovo la mia tessera.')).toBeInTheDocument();
    expect(screen.getByLabelText('Il tuo messaggio')).toHaveValue('');
  });

  it('invia una contestazione collegata a una prenotazione', async () => {
    const calls = supportApi();
    const { user } = renderApp('/area/assistenza');
    await user.click(await screen.findByRole('radio', { name: 'Contestazione' }));
    const select = screen.getByLabelText('Riguarda la prenotazione…');
    expect(await within(select).findByRole('option', { name: /Calcio 1.*18:00–19:30/ })).toBeInTheDocument();
    await user.selectOptions(select, within(select).getByRole('option', { name: /Tennis 1.*10:00–11:00/ }));
    await user.type(screen.getByLabelText('Il tuo messaggio'), 'Ero in reception e ho pagato.');
    await user.click(screen.getByRole('button', { name: 'Invia' }));

    await screen.findByText(RECEIVED);
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/disputes');
    expect(post?.body).toEqual({ type: 'dispute', message: 'Ero in reception e ho pagato.', bookingId: BOOKING_ID });
  });

  it('scegliendo di nuovo «Nessuna» il corpo non contiene bookingId', async () => {
    const calls = supportApi();
    const { user } = renderApp('/area/assistenza');
    const select = await screen.findByLabelText('Riguarda la prenotazione…');
    await within(select).findByRole('option', { name: /Tennis 1/ });
    await user.selectOptions(select, within(select).getByRole('option', { name: /Tennis 1/ }));
    await user.selectOptions(select, 'Nessuna');
    await user.type(screen.getByLabelText('Il tuo messaggio'), 'Ciao');
    await user.click(screen.getByRole('button', { name: 'Invia' }));
    await screen.findByText(RECEIVED);
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/me/disputes');
    expect(post?.body).not.toHaveProperty('bookingId');
  });

  it("con il messaggio vuoto mostra un errore semplice e non chiama l'API", async () => {
    const calls = supportApi();
    const { user } = renderApp('/area/assistenza');
    await user.click(await screen.findByRole('button', { name: 'Invia' }));
    expect(await screen.findByText('Scrivi un messaggio per la reception.')).toBeInTheDocument();
    expect(screen.getByLabelText('Il tuo messaggio')).toHaveAttribute('aria-invalid', 'true');
    // Anche solo spazi non basta.
    await user.type(screen.getByLabelText('Il tuo messaggio'), '   ');
    await user.click(screen.getByRole('button', { name: 'Invia' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('conta i caratteri e ne ammette al massimo 2000', async () => {
    supportApi();
    const { user } = renderApp('/area/assistenza');
    const field = await screen.findByLabelText('Il tuo messaggio');
    expect(screen.getByText('0 / 2000 caratteri')).toBeInTheDocument();
    await user.type(field, 'abc');
    expect(screen.getByText('3 / 2000 caratteri')).toBeInTheDocument();
    expect(field).toHaveAttribute('maxlength', '2000');
  });

  it("mostra l'errore in parole semplici quando ci sono già 5 richieste aperte", async () => {
    supportApi([], { 'POST /api/me/disputes': { status: 429, body: { error: { code: 'TOO_MANY_OPEN_REQUESTS' } } } });
    const { user } = renderApp('/area/assistenza');
    await user.type(await screen.findByLabelText('Il tuo messaggio'), 'Ancora una');
    await user.click(screen.getByRole('button', { name: 'Invia' }));
    expect(await screen.findByText('Hai già 5 richieste aperte: aspetta una risposta prima di inviarne altre.')).toBeInTheDocument();
    expect(screen.queryByText(RECEIVED)).not.toBeInTheDocument();
  });

  it('elenca le richieste con tipo, stato in testo, messaggio, prenotazione e risposta dello staff', async () => {
    supportApi([
      dispute({ id: 'd1' }),
      dispute({
        id: 'd2',
        type: 'support',
        status: 'accepted',
        message: 'Strike sbagliato.',
        booking: { id: BOOKING_ID, courtName: 'Tennis 1', startsAt: rome(TOMORROW, '10:00') },
        resolvedAt: rome(TOMORROW, '12:00'),
        resolutionNote: 'Hai ragione, abbiamo corretto.',
      }),
      dispute({ id: 'd3', status: 'rejected' }),
      dispute({ id: 'd4', status: 'closed' }),
    ]);
    renderApp('/area/assistenza');
    const list = await screen.findByRole('list', { name: 'Le tue richieste' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent('Contestazione');
    expect(items[0]).toHaveTextContent('Aperta');
    expect(items[0]).toHaveTextContent('Ho pagato ma risulto non in regola.');
    expect(items[1]).toHaveTextContent('Richiesta di aiuto');
    expect(items[1]).toHaveTextContent('Accolta');
    expect(items[1]).toHaveTextContent(/Tennis 1.*10:00/);
    expect(items[1]).toHaveTextContent('Risposta della reception');
    expect(items[1]).toHaveTextContent('Hai ragione, abbiamo corretto.');
    expect(items[2]).toHaveTextContent('Respinta');
    expect(items[3]).toHaveTextContent('Risolta');
    expect(items[0]).not.toHaveTextContent('Risposta della reception');
  });

  it('senza richieste lo dice', async () => {
    supportApi();
    renderApp('/area/assistenza');
    expect(await screen.findByText('Non hai ancora inviato richieste.')).toBeInTheDocument();
  });
});
