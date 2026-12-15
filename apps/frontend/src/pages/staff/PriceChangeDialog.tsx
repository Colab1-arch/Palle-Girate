import { useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { TextField } from '../../components/fields';
import { api } from '../../lib/api';
import { centsToEuroText, parseEuroToCents } from '../../lib/money';
import { useStaffT } from '../../lib/useStaffT';

/** Cambio di prezzo dell'admin per una prenotazione con etichetta non pagata (E7): importo e nota obbligatoria. */
export function PriceChangeDialog({ bookingId, currentCents, onClose, onChanged }: {
  bookingId: string;
  currentCents: number;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { t } = useStaffT();
  const [priceText, setPriceText] = useState(centsToEuroText(currentCents));
  const [note, setNote] = useState('');
  const priceCents = parseEuroToCents(priceText);
  const trimmed = note.trim();
  return (
    <ConfirmDialog
      title={t('priceChange.title')}
      confirmLabel={t('priceChange.confirm')}
      cancelLabel={t('priceChange.keep')}
      disabled={priceCents === null || trimmed === ''}
      run={() => api.patch(`/api/staff/bookings/${bookingId}/price`, { priceCents, note: trimmed })}
      onDone={onChanged}
      onClose={onClose}
    >
      <p>{t('priceChange.intro')}</p>
      <TextField
        label={t('priceChange.priceLabel')}
        inputMode="decimal"
        value={priceText}
        error={priceCents === null ? t('priceChange.priceInvalid') : undefined}
        onChange={(event) => { setPriceText(event.target.value); }}
      />
      <TextField
        label={t('priceChange.noteLabel')}
        value={note}
        maxLength={500}
        hint={trimmed === '' ? t('priceChange.missingNote') : undefined}
        onChange={(event) => { setNote(event.target.value); }}
      />
    </ConfirmDialog>
  );
}
