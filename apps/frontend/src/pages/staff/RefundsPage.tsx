import { useState } from 'react';
import { Link } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Loading } from '../../components/Loading';
import { api } from '../../lib/api';
import { useRefunds } from '../../lib/staffQueries';
import type { RefundDue } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

/** Rimborsi da fare: prenotazioni già pagate e poi annullate per la chiusura di un campo o dall'admin (straordinaria). */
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
      <ul aria-label={t('refunds.title')} className="flex flex-col gap-2">
        {refunds.data.map((refund) => {
          const when = `${format.dayOfInstant(refund.startsAt)}, ${format.time(refund.startsAt)}`;
          return (
            <li key={refund.bookingId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-sage bg-white p-3">
              <div className="flex flex-col gap-1">
                <p className="text-lg font-bold">{t('refunds.amount', { price: format.price(refund.priceCents) })}</p>
                <p>{t('refunds.booking', { when })}</p>
                <p>{refund.cancelReason === 'admin_cancelled' ? t('refunds.reasonAdmin') : t('refunds.reasonClosure')}</p>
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
      <h2 className="text-2xl font-bold">{t('refunds.title')}</h2>
      <p>{t('refunds.help')}</p>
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
