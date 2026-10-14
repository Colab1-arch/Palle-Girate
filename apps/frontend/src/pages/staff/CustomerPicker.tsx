import { useState, type SyntheticEvent } from 'react';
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

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = text.trim();
    if (q.length < 2) {
      setError(t('search.tooShort'));
      return;
    }
    setError(null);
    setQuery(q);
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
      <form onSubmit={handleSubmit} className="flex flex-col gap-3" noValidate>
        <TextField
          label={t('search.field')}
          hint={t('search.hint')}
          name="customerSearch"
          autoComplete="off"
          value={text}
          onChange={(event) => { setText(event.target.value); }}
        />
        {error ? <Alert>{error}</Alert> : null}
        <Button type="submit" variant="secondary" className="self-start">
          {t('search.submit')}
        </Button>
      </form>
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
