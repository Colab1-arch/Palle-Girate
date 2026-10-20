import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AVAILABILITY, INFO, STATUS_OK } from '../test/fixtures';
import { meAs, mockApi, renderApp } from '../test/render';

function accountApi(initialStatus: Record<string, unknown>, extra: Parameters<typeof mockApi>[0] = {}) {
  let status = initialStatus;
  const calls = mockApi({
    'GET /api/auth/me': meAs('customer'),
    'GET /api/me/status': () => ({ body: status }),
    'GET /api/me/bookings?scope=upcoming': { body: [] },
    'GET /api/me/bookings?scope=past': { body: [] },
    'GET /api/public/availability?days=15': { body: AVAILABILITY },
    'GET /api/public/info': { body: INFO },
    ...extra,
  });
  return {
    calls,
    setStatus: (next: Record<string, unknown>) => {
      status = next;
    },
  };
}

const PENDING = { ...STATUS_OK, status: 'deletion_pending', deletionDebtCents: 7200 };
const STAY_VALID = 'Le tue prenotazioni restano valide finché il conto non è saldato: se non puoi venire, cancellale.';
const PENDING_TEXT = /Il tuo account sarà cancellato quando avrai saldato .*72,00.* in reception\./;

describe("cancellazione dell'account", () => {
  it('spiega in parole semplici cosa succede e chiede una conferma esplicita', async () => {
    const { calls } = accountApi(STATUS_OK);
    const { user } = renderApp('/area?sezione=profile');
    expect(await screen.findByRole('heading', { name: 'Cancella il mio account' })).toBeInTheDocument();
    expect(screen.getByText(/Se non devi pagare nulla, le tue prenotazioni future vengono annullate/)).toBeInTheDocument();
    expect(screen.getByText(/già pagate si rimborsano in reception/)).toBeInTheDocument();
    // Con un debito aperto le prenotazioni restano attive: il testo non deve far credere che siano già annullate.
    expect(screen.getByText(/la cancellazione aspetta/)).toHaveTextContent(STAY_VALID);

    await user.click(screen.getByRole('button', { name: 'Cancella il mio account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Vuoi davvero cancellare il tuo account?' });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'No, tienilo' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it("se la cancellazione è immediata azzera l'accesso e torna alla bacheca con l'avviso", async () => {
    const { calls } = accountApi(STATUS_OK, {
      'POST /api/me/account/delete': { body: { status: 'anonymized' } },
    });
    const { user, router } = renderApp('/area?sezione=profile');
    await user.click(await screen.findByRole('button', { name: 'Cancella il mio account' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sì, cancella il mio account' }));

    expect(await screen.findByText('Il tuo account è stato cancellato.')).toBeInTheDocument();
    const post = calls.find((c) => c.path === '/api/me/account/delete');
    expect(post?.method).toBe('POST');
    expect(post?.body).toBeUndefined();
    expect(post?.headers.has('content-type')).toBe(false);
    expect(post?.headers.get('x-csrf-token')).toBe('csrf-1');
    expect(router.state.location.pathname).toBe('/');
    // Utente anonimo: compare Accedi (e non Registrati), spariscono Esci e l'area.
    expect(await screen.findByRole('link', { name: 'Accedi' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Registrati' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Esci' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Le mie prenotazioni' })).not.toBeInTheDocument();
    // L'avviso non resta nello stato della cronologia: ricaricando la pagina non ricompare.
    expect(router.state.location.state).toBeNull();
    // ...ma l'avviso resta visibile nella pagina in cui si è atterrati.
    expect(screen.getByText('Il tuo account è stato cancellato.')).toBeInTheDocument();
  });

  it("se la cancellazione va in attesa mostra l'importo e l'avviso resta in ogni sezione", async () => {
    const { setStatus } = accountApi(STATUS_OK, {
      'POST /api/me/account/delete': { body: { status: 'deletion_pending', openDebtCents: 7200 } },
    });
    const { user } = renderApp('/area?sezione=profile');
    await user.click(await screen.findByRole('button', { name: 'Cancella il mio account' }));
    setStatus(PENDING);
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sì, cancella il mio account' }));

    expect(await screen.findByText(PENDING_TEXT)).toHaveTextContent(STAY_VALID);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annulla la richiesta di cancellazione' })).toBeInTheDocument();
    // Non si può chiederla di nuovo.
    expect(screen.queryByRole('button', { name: 'Cancella il mio account' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Prenotazioni' }));
    expect(await screen.findByText(PENDING_TEXT)).toBeInTheDocument();
  });

  it("con deletion_pending al caricamento mostra subito l'avviso con l'importo", async () => {
    accountApi(PENDING);
    renderApp('/area');
    expect(await screen.findByText(PENDING_TEXT)).toHaveTextContent(STAY_VALID);
  });

  it("«Annulla la richiesta di cancellazione» chiama withdraw e toglie l'avviso", async () => {
    const { calls, setStatus } = accountApi(PENDING, {
      'POST /api/me/account/delete/withdraw': { status: 204 },
    });
    const { user } = renderApp('/area');
    const button = await screen.findByRole('button', { name: 'Annulla la richiesta di cancellazione' });
    setStatus(STATUS_OK);
    await user.click(button);

    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/me/account/delete/withdraw')).toBe(true);
    await screen.findByRole('button', { name: 'Prenotazioni' });
    expect(screen.queryByText(/Il tuo account sarà cancellato/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annulla la richiesta di cancellazione' })).not.toBeInTheDocument();
  });

  it('mostra l\'errore in parole semplici se la cancellazione non riesce', async () => {
    accountApi(STATUS_OK, {
      'POST /api/me/account/delete': { status: 409, body: { error: { code: 'INVALID_STATE' } } },
    });
    const { user } = renderApp('/area?sezione=profile');
    await user.click(await screen.findByRole('button', { name: 'Cancella il mio account' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Sì, cancella il mio account' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Questa operazione non è più possibile');
  });
});
