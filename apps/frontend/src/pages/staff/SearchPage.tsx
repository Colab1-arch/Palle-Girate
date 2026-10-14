import { useState, type SyntheticEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { TextField } from '../../components/fields';
import { api, ApiError } from '../../lib/api';
import { useStaffT } from '../../lib/useStaffT';
import { CustomerHits } from './CustomerHits';

/** Un numero tessera: 10 caratteri alfanumerici (come accettato dall'API). */
const CARD_NUMBER = /^[0-9A-Za-z]{10}$/;

/** Ricerca per nome, email o numero tessera. Un numero tessera esatto apre subito la scheda. */
export function SearchPage() {
  const { t, errorText } = useStaffT();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const submitted = params.get('q') ?? '';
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
          void navigate(`/gestionale/clienti/${found.customerId}`);
          return;
        } catch (e) {
          // Dieci lettere possono essere anche un cognome: se non è una tessera si cerca per nome.
          if (!(e instanceof ApiError && e.status === 404)) throw e;
        }
      }
      setParams({ q }, { replace: true });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('search.title')}</h2>
      <form onSubmit={(event) => void handleSubmit(event)} className="flex max-w-xl flex-col gap-3" noValidate>
        <TextField
          label={t('search.field')}
          hint={t('search.hint')}
          name="q"
          autoComplete="off"
          autoFocus
          value={text}
          onChange={(event) => { setText(event.target.value); }}
        />
        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" disabled={busy}>
          {busy ? t('common.wait') : t('search.submit')}
        </Button>
      </form>
      <CustomerHits
        query={submitted}
        renderAction={(hit) => (
          <Link to={`/gestionale/clienti/${hit.customerId}`} className={buttonClasses()}>
            {t('search.open')}
          </Link>
        )}
      />
    </>
  );
}
