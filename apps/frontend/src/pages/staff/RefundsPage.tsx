import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { PageTitle } from '../../components/PageTitle';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loading } from '../../components/Loading';
import { api } from '../../lib/api';
import { useRefunds } from '../../lib/staffQueries';
import type { RefundDue } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

/** Perché c'è il rimborso; senza un motivo noto è la chiusura di un campo. */
const REASON: Record<string, string> = {
  admin_cancelled: 'refunds.reasonAdmin',
  account_deleted: 'refunds.reasonAccount',
};

/**
 * Rimborsi da fare: prenotazioni già pagate e poi annullate per la chiusura di un campo, dall'admin (straordinaria) o
 * perché il cliente ha cancellato l'account.
 */
export function RefundsPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const refunds = useRefunds();
  const [target, setTarget] = useState<RefundDue | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  let body;
  if (refunds.isPending) {
    body = <Loading />;
  } else if (refunds.isError) {
    body = <Alert>{errorText(refunds.error)}</Alert>;
  } else if (refunds.data.length === 0) {
    body = <p>{t('refunds.empty')}</p>;
  } else {
    body = (
      <ul aria-label={t('refunds.title')} className="flex flex-col gap-1.5 rounded-2xl border-2 border-line bg-paper p-2">
        {refunds.data.map((refund) => {
          const when = `${format.dayOfInstant(refund.startsAt)}, ${format.time(refund.startsAt)}`;
          return (
            <li key={refund.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] bg-white px-3.5 py-2.5">
              <div className="flex flex-col gap-1">
                <p className="display text-xl">{t('refunds.amount', { price: format.price(refund.priceCents) })}</p>
                <p>{t('refunds.booking', { when })}</p>
                <p>{t(REASON[refund.cancelReason ?? ''] ?? 'refunds.reasonClosure')}</p>
                {refund.customerId ? (
                  <Link to={`/gestionale/clienti/${refund.customerId}`} className="font-semibold underline">
                    {t('refunds.openCustomer')}
                  </Link>
                ) : null}
              </div>
              <Button
                aria-label={`${t('refunds.done')}: ${format.price(refund.priceCents)}, ${when}`}
                onClick={() => {
                  setNotice(null);
                  setTarget(refund);
                }}
              >
                {t('refunds.done')}
              </Button>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <PageTitle size="md" title={t('refunds.title')} />
      <p className="max-w-[80ch] text-[16.5px] text-moss">{t('refunds.help')}</p>
      {refunds.data && refunds.data.length > 0 ? (
        <div className="flex flex-wrap gap-3.5">
          <p className="rounded-xl border-2 border-line bg-paper px-4 py-2.5">
            <span className="kicker block">{t('refunds.total')}</span>
            <b className="display text-[28px]">{format.priceShort(refunds.data.reduce((s, e) => s + e.priceCents, 0))}</b>
          </p>
          <p className="rounded-xl border-2 border-line bg-paper px-4 py-2.5">
            <span className="kicker block">{t('refunds.count')}</span>
            <b className="display text-[28px]">{refunds.data.length}</b>
          </p>
        </div>
      ) : null}
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
      {target ? (
        <ConfirmDialog
          title={t('refunds.confirmTitle')}
          confirmLabel={t('refunds.confirm')}
          cancelLabel={t('refunds.cancel')}
          run={() => api.post(`/api/staff/bookings/${target.bookingId}/refund`)}
          onDone={() => {
            setTarget(null);
            setNotice(t('refunds.recorded'));
          }}
          onClose={() => { setTarget(null); }}
        >
          <p className="text-2xl font-bold">{t('refunds.amount', { price: format.price(target.priceCents) })}</p>
          <p>{t('refunds.booking', { when: `${format.dayOfInstant(target.startsAt)}, ${format.time(target.startsAt)}` })}</p>
          <p>{t('refunds.confirmText')}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
