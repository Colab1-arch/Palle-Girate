import { priceRequestSchema } from '@palle/shared';
import { useState } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Loading } from '../../../components/Loading';
import { TextField } from '../../../components/fields';
import { api } from '../../../lib/api';
import { centsToEuroText, parseEuroToCents } from '../../../lib/money';
import { usePublicInfo } from '../../../lib/queries';
import type { PublicInfo } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

type Court = PublicInfo['courts'][number];

function CourtPriceRow({ court, onSaved }: { court: Court; onSaved: (message: string) => void }) {
  const { t } = useStaffT();
  const format = useFormatters();
  const [text, setText] = useState(centsToEuroText(court.priceCents));
  const [invalid, setInvalid] = useState(false);
  const [newCents, setNewCents] = useState<number | null>(null);

  function review() {
    const cents = parseEuroToCents(text);
    const parsed = cents === null ? null : priceRequestSchema.safeParse({ priceCents: cents });
    if (!parsed?.success) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setNewCents(parsed.data.priceCents);
  }

  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-3">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
      >
        <div className="flex-1">
          <TextField
            label={t('prices.field', { court: court.name })}
            {...(court.active ? {} : { hint: t('prices.inactive') })}
            inputMode="decimal"
            value={text}
            error={invalid ? t('prices.invalid') : undefined}
            onChange={(event) => { setText(event.target.value); }}
          />
        </div>
        <Button type="submit">{t('prices.change', { court: court.name })}</Button>
      </form>
      {newCents !== null ? (
        <ConfirmDialog
          title={t('prices.confirmTitle')}
          confirmLabel={t('prices.confirm')}
          cancelLabel={t('prices.back')}
          run={() => api.put(`/api/admin/courts/${court.courtId}/price`, { priceCents: newCents })}
          onDone={() => {
            setNewCents(null);
            onSaved(t('prices.done', { court: court.name }));
          }}
          onClose={() => { setNewCents(null); }}
        >
          <p className="text-xl font-bold">{t('prices.confirmText', { court: court.name, old: format.price(court.priceCents), new: format.price(newCents) })}</p>
        </ConfirmDialog>
      ) : null}
    </li>
  );
}

/** Prezzo di ogni campo (solo admin): vale per le nuove prenotazioni. */
export function PricesPage() {
  const { t, errorText } = useStaffT();
  const info = usePublicInfo();
  const [notice, setNotice] = useState<string | null>(null);

  let body;
  if (info.isPending) {
    body = <Loading />;
  } else if (info.isError) {
    body = <Alert>{errorText(info.error)}</Alert>;
  } else if (info.data.courts.length === 0) {
    body = <p>{t('prices.noCourts')}</p>;
  } else {
    body = (
      <ul className="flex max-w-2xl flex-col gap-3">
        {info.data.courts.map((court) => (
          // La chiave include il prezzo: dopo il salvataggio la riga riparte dal prezzo nuovo letto dal server.
          <CourtPriceRow key={`${court.courtId}-${court.priceCents}`} court={court} onSaved={setNotice} />
        ))}
      </ul>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('prices.title')}</h2>
      <p>{t('prices.intro')}</p>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
    </>
  );
}
