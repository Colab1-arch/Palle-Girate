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
    <ul aria-label={t('search.results')} className="flex flex-col gap-2">
      {search.data.map((hit) => (
        <li key={hit.customerId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-3">
          <div>
            <p className="text-lg font-bold">{customerLabel(hit)}</p>
            <p>{hit.email ?? t('search.noEmail')}</p>
            <p>{hit.cardNumber ? t('search.card', { number: hit.cardNumber, status: t(`card.status.${hit.cardStatus ?? 'none'}`) }) : t('search.noCard')}</p>
          </div>
          {renderAction(hit)}
        </li>
      ))}
    </ul>
  );
}
