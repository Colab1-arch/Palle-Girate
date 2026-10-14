import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { cardQrDataUrl } from '../../lib/qr';
import { useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel } from '../../lib/staffTypes';
import { useStaffT } from '../../lib/useStaffT';

/** Stampa solo la tessera, nel formato ID-1 (85,6 × 54 mm), senza margini. */
const PRINT_CSS = '@page { size: 85.6mm 54mm; margin: 0 } @media print { html, body { margin: 0; background: #fff } }';

/** Tessera stampabile (formato ID-1, 85,6 × 54 mm): nome, numero e QR del solo numero. */
export function CardPrintPage() {
  const { customerId = '' } = useParams();
  const { t, errorText } = useStaffT();
  const customer = useStaffCustomer(customerId);
  const number = customer.data?.card?.number ?? null;
  const [qr, setQr] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    if (number === null) return;
    let current = true;
    cardQrDataUrl(number).then(
      (url) => {
        if (current) setQr(url);
      },
      () => {
        if (current) setQrFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [number]);

  if (customer.isPending) return <Loading />;
  if (customer.isError) return <Alert>{errorText(customer.error)}</Alert>;
  if (number === null) return <Alert>{t('print.noCard')}</Alert>;

  return (
    <>
      <style>{PRINT_CSS}</style>
      <h2 className="text-2xl font-bold print:hidden">{t('print.title')}</h2>
      <p className="print:hidden">{t('print.help')}</p>
      <div className="print:hidden">
        <Button disabled={qr === null} onClick={() => { window.print(); }}>
          {t('print.button')}
        </Button>
      </div>
      {qrFailed ? <Alert>{t('print.qrFailed')}</Alert> : null}
      <article
        aria-label={t('print.cardLabel')}
        className="box-border flex h-[54mm] w-[85.6mm] items-center justify-between gap-2 overflow-hidden rounded-xl border-2 border-brand bg-white p-[4mm] text-brand print:rounded-none print:border-0"
      >
        <div className="flex min-w-0 flex-col justify-between self-stretch">
          <p className="text-[4mm] font-bold">{t('print.brand')}</p>
          <div>
            <p className="break-words text-[5mm] font-bold leading-tight">{customerLabel(customer.data)}</p>
            <p className="mt-1 font-mono text-[4.5mm] font-bold tracking-widest">{number}</p>
          </div>
        </div>
        {qr ? <img src={qr} alt={t('print.qrAlt', { number })} className="h-[30mm] w-[30mm] shrink-0" /> : <div className="h-[30mm] w-[30mm] shrink-0" />}
      </article>
    </>
  );
}
