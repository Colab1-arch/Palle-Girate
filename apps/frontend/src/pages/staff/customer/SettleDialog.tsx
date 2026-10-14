import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { api } from '../../../lib/api';
import type { CustomerStatus } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

export interface SettleResult {
  paymentIds: string[];
  totalCents: number;
  strikesCleared: number;
}

/** «Salda tutto»: un solo incasso in contanti che chiude tutti i debiti aperti del cliente. */
export function SettleDialog({ customerId, debt, onClose, onDone }: {
  customerId: string;
  debt: CustomerStatus['openDebt'];
  onClose: () => void;
  onDone: (result: SettleResult) => void;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  return (
    <ConfirmDialog
      title={t('settle.title')}
      confirmLabel={t('settle.confirm')}
      cancelLabel={t('settle.cancel')}
      run={() => api.post<SettleResult>(`/api/staff/customers/${customerId}/settle`)}
      onDone={onDone}
      onClose={onClose}
    >
      <p className="text-2xl font-bold">{t('settle.amount', { price: format.price(debt.totalCents) })}</p>
      <ul className="list-disc pl-6">
        {debt.fineCents > 0 ? <li>{t('settle.fines', { price: format.price(debt.fineCents) })}</li> : null}
        {debt.lateCancellationCents > 0 ? <li>{t('settle.late', { price: format.price(debt.lateCancellationCents) })}</li> : null}
      </ul>
      <p>{t('pay.cash')}</p>
    </ConfirmDialog>
  );
}
