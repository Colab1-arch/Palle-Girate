import { useParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useStaffCustomer } from '../../lib/staffQueries';
import { customerLabel } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

/** Tessera stampabile (formato ID-1, 85,6 × 54 mm): nome, cognome, data di nascita e numero (niente QR, email o scadenza). Il formato di stampa è in `index.css` (`.card-print`). */
export function CardPrintPage() {
  const { customerId = '' } = useParams();
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const customer = useStaffCustomer(customerId);
  const number = customer.data?.card?.number ?? null;

  if (customer.isPending) return <Loading />;
  if (customer.isError) return <Alert>{errorText(customer.error)}</Alert>;
  if (number === null) return <Alert>{t('print.noCard')}</Alert>;

  return (
    <>
      <h2 className="text-2xl font-bold print:hidden">{t('print.title')}</h2>
      <p className="print:hidden">{t('print.help')}</p>
      <div className="print:hidden">
        <Button onClick={() => { window.print(); }}>{t('print.button')}</Button>
      </div>
      <article
        aria-label={t('print.cardLabel')}
        className="card-print box-border flex h-[54mm] w-[85.6mm] items-stretch justify-between gap-2 overflow-hidden rounded-xl border-2 border-brand bg-white p-[4mm] text-brand print:rounded-none print:border-0"
      >
        <div className="flex min-w-0 flex-col justify-between self-stretch">
          <p className="text-[4mm] font-bold">{t('print.brand')}</p>
          <div>
            <p className="break-words text-[5mm] font-bold leading-tight">{customerLabel(customer.data)}</p>
            {customer.data.birthDate ? <p className="text-[3.5mm]">{format.shortDate(customer.data.birthDate)}</p> : null}
            <p className="mt-1 font-mono text-[4.5mm] font-bold tracking-widest">{number}</p>
          </div>
        </div>
      </article>
    </>
  );
}
