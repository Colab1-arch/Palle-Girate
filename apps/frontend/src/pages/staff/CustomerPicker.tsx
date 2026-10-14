import { useState, type KeyboardEvent } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { TextField } from '../../components/fields';
import { customerLabel, type CustomerSearchHit } from '../../lib/staffTypes';
import { useStaffT } from '../../lib/useStaffT';
import { CustomerHits } from './CustomerHits';

interface CustomerPickerProps {
  selected: CustomerSearchHit | null;
  onSelect: (hit: CustomerSearchHit | null) => void;
}

/** Sceglie un cliente cercando per nome, email o numero tessera. */
export function CustomerPicker({ selected, onSelect }: CustomerPickerProps) {
  const { t } = useStaffT();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  function search() {
    const q = text.trim();
    if (q.length < 2) {
      setError(t('search.tooShort'));
      return;
    }
    setError(null);
    setQuery(q);
  }

  /** Il selettore sta dentro il modulo dell'evento: Invio cerca soltanto, non invia il modulo intorno. */
  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    search();
  }

  if (selected) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-brand bg-white p-3">
        <p className="text-lg font-bold">{t('picker.selected', { name: customerLabel(selected) })}</p>
        <Button variant="secondary" onClick={() => { onSelect(null); }}>
          {t('picker.change')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div role="search" className="flex flex-col gap-3">
        <TextField
          label={t('search.field')}
          hint={t('search.hint')}
          name="customerSearch"
          autoComplete="off"
          value={text}
          onChange={(event) => { setText(event.target.value); }}
          onKeyDown={handleKeyDown}
        />
        {error ? <Alert>{error}</Alert> : null}
        <Button type="button" variant="secondary" className="self-start" onClick={search}>
          {t('search.submit')}
        </Button>
      </div>
      <CustomerHits
        query={query}
        renderAction={(hit) => (
          <Button onClick={() => { onSelect(hit); }} aria-label={`${t('picker.choose')}: ${customerLabel(hit)}`}>
            {t('picker.choose')}
          </Button>
        )}
      />
    </div>
  );
}
