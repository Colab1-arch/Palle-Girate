import { localDateOf, renewCardValidity } from '@palle/shared';
import { useState } from 'react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { SelectField, TextField } from '../../../components/fields';
import { api } from '../../../lib/api';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';

interface CardDialogProps {
  cardId: string;
  cardNumber: string;
  onClose: () => void;
  onDone: () => void;
}

/** Attivazione di una tessera in attesa, con la consegna della tessera stampata. Nessuna verifica del documento (spec allineamento §7.1). */
export function ActivateCardDialog({ cardId, cardNumber, onClose, onDone }: CardDialogProps) {
  const { t } = useStaffT();
  return (
    <ConfirmDialog
      title={t('card.activateTitle')}
      confirmLabel={t('card.activateConfirm')}
      cancelLabel={t('card.activateCancel')}
      run={() => api.post(`/api/staff/cards/${cardId}/activate`)}
      onDone={onDone}
      onClose={onClose}
    >
      <p>{t('card.activateText', { number: cardNumber })}</p>
    </ConfirmDialog>
  );
}

/** Blocco della tessera per smarrimento o altro motivo (non legato agli strike). */
export function BlockCardDialog({ cardId, cardNumber, onClose, onDone }: CardDialogProps) {
  const { t } = useStaffT();
  const [reason, setReason] = useState<'lost' | 'other'>('lost');
  const [note, setNote] = useState('');
  return (
    <ConfirmDialog
      title={t('card.blockTitle')}
      confirmLabel={t('card.blockConfirm')}
      cancelLabel={t('card.blockCancel')}
      run={() => api.post(`/api/staff/cards/${cardId}/block`, note.trim() === '' ? { reason } : { reason, note: note.trim() })}
      onDone={onDone}
      onClose={onClose}
    >
      <p>{t('card.blockText', { number: cardNumber })}</p>
      <SelectField
        label={t('card.blockReason')}
        value={reason}
        onChange={(event) => { setReason(event.target.value === 'other' ? 'other' : 'lost'); }}
      >
        <option value="lost">{t('card.reason.lost')}</option>
        <option value="other">{t('card.reason.other')}</option>
      </SelectField>
      <TextField label={t('card.blockNote')} value={note} maxLength={500} onChange={(event) => { setNote(event.target.value); }} />
    </ConfirmDialog>
  );
}

export function UnblockCardDialog({ cardId, cardNumber, onClose, onDone }: CardDialogProps) {
  const { t } = useStaffT();
  return (
    <ConfirmDialog
      title={t('card.unblockTitle')}
      confirmLabel={t('card.unblockConfirm')}
      cancelLabel={t('card.unblockCancel')}
      run={() => api.post(`/api/staff/cards/${cardId}/unblock`)}
      onDone={onDone}
      onClose={onClose}
    >
      <p>{t('card.unblockText', { number: cardNumber })}</p>
    </ConfirmDialog>
  );
}

interface RenewCardDialogProps extends Omit<CardDialogProps, 'onDone'> {
  validFrom: string;
  validUntil: string;
  /** Con la nuova data di fine, dopo il rinnovo. */
  onRenewed: (validUntil: string) => void;
}

/** Rinnovo annuale (solo admin): il testo dice la nuova fine prima della conferma. */
export function RenewCardDialog({ cardId, cardNumber, validFrom, validUntil, onClose, onRenewed }: RenewCardDialogProps) {
  const { t } = useStaffT();
  const format = useFormatters();
  const renewed = renewCardValidity({ validFrom, validUntil }, localDateOf(new Date()));
  return (
    <ConfirmDialog
      title={t('card.renewTitle')}
      confirmLabel={t('card.renewConfirm')}
      cancelLabel={t('card.renewCancel')}
      run={() => api.post<{ validFrom: string; validUntil: string }>(`/api/staff/cards/${cardId}/renew`)}
      onDone={(result) => { onRenewed(result.validUntil); }}
      onClose={onClose}
    >
      <p>{t('card.renewText', { number: cardNumber, date: format.shortDate(renewed.validUntil) })}</p>
    </ConfirmDialog>
  );
}
