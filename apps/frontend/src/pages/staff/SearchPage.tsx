import { useState, type SyntheticEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { buttonClasses } from '../../components/Button';
import { PageTitle } from '../../components/PageTitle';
import { api, ApiError } from '../../lib/api';
import { handoverSearch, readHandover } from '../../lib/handover';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { CustomerHits } from './CustomerHits';

/** Un numero tessera: 10 caratteri alfanumerici (come accettato dall'API). */
const CARD_NUMBER = /^[0-9A-Za-z]{10}$/;

/**
 * Ricerca per nome, email o numero tessera. Un numero tessera esatto apre subito la scheda. Dopo «Libera e prenota per
 * chi subentra» campo e ora liberati passano alla scheda scelta.
 */
export function SearchPage() {
  const { t, errorText } = useStaffT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const format = useFormatters();
  const submitted = params.get('q') ?? '';
  const handover = readHandover(params);
  const carry = handoverSearch(handover);
  const [text, setText] = useState(submitted);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const q = text.trim();
    if (q.length < 2) {
      setError(t('search.tooShort'));
      return;
    }
    setBusy(true);
    try {
      if (CARD_NUMBER.test(q)) {
        try {
          const found = await api.get<{ customerId: string }>(`/api/staff/cards/by-number/${q.toUpperCase()}`);
          void navigate(`/gestionale/clienti/${found.customerId}${carry}`);
          return;
        } catch (e) {
          // Dieci lettere possono essere anche un cognome: se non è una tessera si cerca per nome.
          if (!(e instanceof ApiError && e.status === 404)) throw e;
        }
      }
      setParams(handover ? { q, campo: handover.courtId, dalle: handover.startsAt } : { q }, { replace: true });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle size="md" title={t('menu.customers')} />
      {handover ? <Alert tone="info">{t('search.handover', { time: format.time(handover.startsAt) })}</Alert> : null}
      <form onSubmit={(event) => void handleSubmit(event)} role="search" className="grid gap-3 lg:grid-cols-[1fr_auto]" noValidate>
        <div className="flex h-[58px] items-stretch overflow-hidden rounded-xl border-[3px] border-brand bg-white">
          <button type="submit" disabled={busy} className="display flex items-center bg-brand px-[18px] text-[22px] tracking-[.04em] text-cream disabled:opacity-80">
            {busy ? t('common.wait') : t('search.submit')}
          </button>
          <input
            name="q"
            aria-label={t('search.field')}
            aria-describedby="search-hint"
            placeholder={t('search.field')}
            autoComplete="off"
            autoFocus
            value={text}
            onChange={(event) => { setText(event.target.value); }}
            className="min-w-0 flex-1 px-4 text-[19px] font-bold outline-none placeholder:font-normal placeholder:text-[#5b6b60]"
          />
        </div>
        <Link to={`/gestionale/nuovo-cliente${carry}`} className={`${buttonClasses('secondary')} h-[58px] rounded-xl`}>
          {t('today.newCustomer')}
        </Link>
        <p id="search-hint" className="text-[15.5px] text-moss lg:col-span-2">{t('search.hint')}</p>
        {error ? <div className="lg:col-span-2"><Alert>{error}</Alert></div> : null}
      </form>
      <CustomerHits
        query={submitted}
        renderAction={(hit) => (
          <Link to={`/gestionale/clienti/${hit.customerId}${carry}`} className={buttonClasses()}>
            {t('search.open')}
          </Link>
        )}
      />
    </>
  );
}
