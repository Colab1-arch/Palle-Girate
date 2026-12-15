import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { useRefreshStaff, useStaffCustomer } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

export interface PayTarget {
  bookingId: string;
  /** Chi e quando, per esempio «Mario Rossi, Tennis 1, 10:00–11:00». */
  summary: string;
  priceCents: number;
  /** Con il cliente la finestra propone anche il suo debito aperto («Partita e debito»). */
  customerId?: string | null;
}

interface PayDialogProps {
  target: PayTarget;
  onClose: () => void;
  onPaid: (strikesCleared: number) => void;
}

interface PayResult {
  strikesCleared: number;
}

/**
 * Finestra «Incassa» (bozza `incasso.html`): l'importo registrato è sempre l'intero prezzo. Se il cliente ha un debito,
 * si può incassare anche quello: sono le due operazioni di oggi (incasso della partita e «Salda tutto») una dopo l'altra.
 */
export function PayDialog({ target, onClose, onPaid }: PayDialogProps) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const refresh = useRefreshStaff();
  const customer = useStaffCustomer(target.customerId ?? '', Boolean(target.customerId));
  const debt = customer.data?.openDebt;
  // Il debito che si può aggiungere: se la partita stessa è già nel debito (una cancellazione tardiva) non si conta due volte.
  const debtCents = debt ? Math.max(0, debt.totalCents - (debt.bookingIds.includes(target.bookingId) ? target.priceCents : 0)) : 0;
  const hasFines = (debt?.fineCents ?? 0) > 0;
  const [withDebt, setWithDebt] = useState(true);
  // Strike azzerati dall'incasso della partita, se è già registrato: il saldo del debito è fallito e si riprova solo quello.
  const [matchPaid, setMatchPaid] = useState<number | null>(null);
  const includeDebt = debtCents > 0 && withDebt;
  const total = matchPaid !== null ? debtCents : target.priceCents + (includeDebt ? debtCents : 0);

  const pay = useMutation({
    mutationFn: async (): Promise<PayResult> => {
      let cleared = matchPaid;
      if (cleared === null) {
        const first = await api.post<{ paymentId: string; strikesCleared: number }>(`/api/staff/bookings/${target.bookingId}/payments`);
        cleared = first.strikesCleared;
      }
      if (!includeDebt || !target.customerId) return { strikesCleared: cleared };
      try {
        const settled = await api.post<{ strikesCleared: number }>(`/api/staff/customers/${target.customerId}/settle`);
        return { strikesCleared: cleared + settled.strikesCleared };
      } catch (error) {
        // La partita è incassata: lo si ricorda, si aggiornano le schermate e il prossimo tentativo salda solo il debito.
        setMatchPaid(cleared);
        void refresh();
        throw error;
      }
    },
    onSuccess: (result) => {
      void refresh();
      onPaid(result.strikesCleared);
    },
  });

  const option = (on: boolean) => `rounded-xl border-2 px-4 py-3.5 text-left ${on ? 'chosen' : 'border-brand bg-white hover:bg-paper'}`;
  return (
    <Modal title={t('pay.title')} wide onClose={onClose}>
      <p className="text-lg font-bold">{target.summary}</p>
      {matchPaid !== null ? (
        <p className="display text-[46px]">{format.priceShort(debtCents)}</p>
      ) : debtCents > 0 ? (
        <div role="radiogroup" aria-label={t('pay.title')} className="grid gap-3.5 sm:grid-cols-2">
          <button type="button" role="radio" aria-checked={!withDebt} className={option(!withDebt)} onClick={() => { setWithDebt(false); }}>
            <span className="kicker">{t('pay.only')}</span>
            <span className="display my-2 block text-[46px]">{format.priceShort(target.priceCents)}</span>
            <span className="text-[15.5px]">{t('pay.onlyText', { debt: format.priceShort(debtCents) })}</span>
          </button>
          <button type="button" role="radio" aria-checked={withDebt} className={option(withDebt)} onClick={() => { setWithDebt(true); }}>
            <span className="kicker">{t('pay.all')}</span>
            <span className="display my-2 block text-[46px]">{format.priceShort(target.priceCents + debtCents)}</span>
            <span className="text-[15.5px]">
              {t('pay.allText', { price: format.priceShort(target.priceCents), debt: format.priceShort(debtCents) })}
              {hasFines ? ` ${t('pay.strikeGone')}` : ''}
            </span>
          </button>
        </div>
      ) : (
        <p className="display text-[46px]">{format.priceShort(target.priceCents)}</p>
      )}
      <p className="flex items-center gap-2.5 font-bold">
        {t('pay.method')}
        <span className="rounded-[5px] bg-free-bg px-2 py-0.5 text-sm text-free-fg">{t('pay.cash')}</span>
      </p>
      {matchPaid !== null ? (
        <Alert>{t('pay.partial', { price: format.price(target.priceCents), debt: format.price(debtCents) })}</Alert>
      ) : null}
      {pay.error ? <Alert>{errorText(pay.error)}</Alert> : null}
      <div className="flex justify-end gap-3 border-t border-line pt-3.5">
        <Button variant="secondary" onClick={onClose}>
          {matchPaid !== null ? t('common.close') : t('pay.cancel')}
        </Button>
        <Button disabled={pay.isPending || pay.isSuccess} onClick={() => { pay.mutate(); }}>
          {pay.isPending
            ? t('common.wait')
            : t(matchPaid !== null ? 'pay.retrySettle' : 'pay.confirmAmount', { price: format.priceShort(total) })}
        </Button>
      </div>
    </Modal>
  );
}

export function paidNotice(t: ReturnType<typeof useStaffT>['t'], strikesCleared: number): string {
  return strikesCleared > 0 ? t('pay.doneWithStrikes', { count: strikesCleared }) : t('pay.done');
}
