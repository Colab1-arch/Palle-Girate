import type { ReactNode } from 'react';
import { Alert } from '../../components/Alert';
import { Loading } from '../../components/Loading';
import { useCustomerSearch } from '../../lib/staffQueries';
import { customerLabel, type CustomerSearchHit } from '../../lib/staffTypes';
import { useStaffT } from '../../lib/useStaffT';

/** Elenco dei risultati di una ricerca; ogni voce ha la sua azione (aprire la scheda, scegliere il cliente…). */
export function CustomerHits({ query, renderAction }: { query: string; renderAction: (hit: CustomerSearchHit) => ReactNode }) {
  const { t, errorText } = useStaffT();
  const search = useCustomerSearch(query);

  if (query === '') return null;
  if (search.isPending) return <Loading />;
  if (search.isError) return <Alert>{errorText(search.error)}</Alert>;
  if (search.data.length === 0) return <p>{t('search.noResults')}</p>;
  return (
    <ul aria-label={t('search.results')} className="flex flex-col gap-1.5 rounded-2xl border-2 border-line bg-paper p-2">
      {search.data.map((hit) => (
        <li key={hit.customerId} className="grid items-center gap-3 rounded-[10px] bg-white px-3.5 py-2.5 lg:grid-cols-[1.3fr_1.4fr_1.4fr_auto]">
          <p className="display text-[21px]">{customerLabel(hit)}</p>
          <p className="break-all">{hit.email ?? t('search.noEmail')}</p>
          <p className="font-bold">{hit.cardNumber ? t('search.card', { number: hit.cardNumber, status: t(`card.status.${hit.cardStatus ?? 'none'}`) }) : t('search.noCard')}</p>
          {renderAction(hit)}
        </li>
      ))}
    </ul>
  );
}
