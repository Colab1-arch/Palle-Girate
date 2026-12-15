import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../auth/AuthContext';
import { FeaturesProvider } from '../../features/FeaturesContext';
import { meAs, mockApi } from '../../test/render';
import { CUSTOMER_ID, staffCustomer } from '../../test/staffFixtures';
import { PayDialog, type PayTarget } from './PayDialog';

const TARGET: PayTarget = { bookingId: 'b1', summary: 'Mario Rossi, Tennis 1, 10:00–11:00', priceCents: 1200, customerId: CUSTOMER_ID };
const CUSTOMER_PATH = `GET /api/staff/customers/${CUSTOMER_ID}`;
const PAY = 'POST /api/staff/bookings/b1/payments';
const SETTLE = `POST /api/staff/customers/${CUSTOMER_ID}/settle`;

function renderDialog(target: PayTarget = TARGET) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const onPaid = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <FeaturesProvider>
        <AuthProvider>
          <PayDialog target={target} onClose={onClose} onPaid={onPaid} />
        </AuthProvider>
      </FeaturesProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), onPaid, onClose, invalidate };
}

const posts = (calls: ReturnType<typeof mockApi>) => calls.filter((c) => c.method === 'POST').map((c) => `${c.method} ${c.path}`);

describe('gestionale: «Partita e debito» nella finestra Incassa', () => {
  const debt = { fineCents: 1200, lateCancellationCents: 6000, totalCents: 7200, bookingIds: ['b9', 'b8'] };

  it('incassa la partita e salda il debito: due chiamate, poi la finestra si chiude con gli strike azzerati', async () => {
    const calls = mockApi({
      'GET /api/auth/me': meAs('reception'),
      [CUSTOMER_PATH]: { body: staffCustomer({ openDebt: debt }) },
      [PAY]: { status: 201, body: { paymentId: 'p1', strikesCleared: 0 } },
      [SETTLE]: { body: { strikesCleared: 1 } },
    });
    const { user, onPaid, invalidate } = renderDialog();
    await user.click(await screen.findByRole('button', { name: /^Incassato · 84\s€$/ }));

    await waitFor(() => { expect(onPaid).toHaveBeenCalledWith(1); });
    expect(posts(calls)).toEqual([PAY, SETTLE]);
    expect(invalidate).toHaveBeenCalled();
  });

  it('se il saldo fallisce: la partita risulta incassata, le schermate si aggiornano e il nuovo tentativo salda solo il debito', async () => {
    let settleFails = true;
    const calls = mockApi({
      'GET /api/auth/me': meAs('reception'),
      [CUSTOMER_PATH]: { body: staffCustomer({ openDebt: debt }) },
      [PAY]: { status: 201, body: { paymentId: 'p1', strikesCleared: 0 } },
      [SETTLE]: () => (settleFails ? { status: 500, body: { error: { code: 'INTERNAL' } } } : { body: { strikesCleared: 1 } }),
    });
    const { user, onPaid, invalidate } = renderDialog();
    await user.click(await screen.findByRole('button', { name: /^Incassato · 84\s€$/ }));

    expect(await screen.findByText(/L'incasso della partita \(12,00\s€\) è registrato\. Il debito di 72,00\s€ invece non è stato saldato/)).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalled();
    expect(onPaid).not.toHaveBeenCalled();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(screen.getByText('Chiudi', { selector: 'button' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'No, torna indietro' })).not.toBeInTheDocument();

    settleFails = false;
    await user.click(screen.getByRole('button', { name: /^Riprova a saldare il debito · 72\s€$/ }));
    await waitFor(() => { expect(onPaid).toHaveBeenCalledWith(1); });
    expect(posts(calls)).toEqual([PAY, SETTLE, SETTLE]);
  });

  it('se la partita è già nel debito (cancellazione tardiva) il debito da aggiungere è il resto, non zero', async () => {
    const lateDebt = { fineCents: 1200, lateCancellationCents: 1200, totalCents: 2400, bookingIds: ['b9', 'b1'] };
    mockApi({ 'GET /api/auth/me': meAs('reception'), [CUSTOMER_PATH]: { body: staffCustomer({ openDebt: lateDebt }) } });
    renderDialog();

    expect(await screen.findByRole('radio', { name: /^Partita e debito\s*24\s€/ })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /^Solo la partita di oggi\s*12\s€\s*Il debito di 12\s€ resta da pagare/ })).toBeInTheDocument();
  });
});
