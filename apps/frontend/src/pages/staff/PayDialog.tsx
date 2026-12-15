import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { useStaffCustomer } from '../../lib/staffQueries';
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
  const customer = useStaffCustomer(target.customerId ?? '', Boolean(target.customerId));
  const debt = customer.data?.openDebt;
  // Il debito che si può aggiungere: non conta la partita stessa se è già tra le multe.
  const debtCents = debt && !debt.bookingIds.includes(target.bookingId) ? debt.totalCents : 0;
  const hasFines = (debt?.fineCents ?? 0) > 0;
  const [withDebt, setWithDebt] = useState(true);
  const [partial, setPartial] = useState<string | null>(null);
  const includeDebt = debtCents > 0 && withDebt;
  const total = target.priceCents + (includeDebt ? debtCents : 0);

  const pay = useMutation({
    mutationFn: async (): Promise<PayResult> => {
      const first = await api.post<{ paymentId: string; strikesCleared: number }>(`/api/staff/bookings/${target.bookingId}/payments`);
      if (!includeDebt || !target.customerId) return { strikesCleared: first.strikesCleared };
      try {
        const settled = await api.post<{ strikesCleared: number }>(`/api/staff/customers/${target.customerId}/settle`);
        return { strikesCleared: first.strikesCleared + settled.strikesCleared };
      } catch {
        setPartial(t('pay.partial', { price: format.price(target.priceCents), debt: format.price(debtCents) }));
        throw new Error('partial');
      }
    },
    onSuccess: (result) => { onPaid(result.strikesCleared); },
  });

  const option = (on: boolean) => `rounded-xl border-2 px-4 py-3.5 text-left ${on ? 'chosen' : 'border-brand bg-white hover:bg-paper'}`;
  return (
    <Modal title={t('pay.title')} wide onClose={onClose}>
      <p className="text-lg font-bold">{target.summary}</p>
      {debtCents > 0 ? (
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
      {partial ? <Alert>{partial}</Alert> : pay.error ? <Alert>{errorText(pay.error)}</Alert> : null}
      <div className="flex justify-end gap-3 border-t border-line pt-3.5">
        <Button variant="secondary" onClick={onClose}>
          {t('pay.cancel')}
        </Button>
        <Button disabled={pay.isPending || pay.isSuccess} onClick={() => { setPartial(null); pay.mutate(); }}>
          {pay.isPending ? t('common.wait') : t('pay.confirmAmount', { price: format.priceShort(total) })}
        </Button>
      </div>
    </Modal>
  );
}

export function paidNotice(t: ReturnType<typeof useStaffT>['t'], strikesCleared: number): string {
  return strikesCleared > 0 ? t('pay.doneWithStrikes', { count: strikesCleared }) : t('pay.done');
}
