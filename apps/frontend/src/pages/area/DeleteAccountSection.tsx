import type { DeletionOutcome } from '@palle/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useCustomerStatus } from '../../lib/queries';
import { useFormatters } from '../../lib/useFormatters';

function ConfirmDeleteDialog({ onClose }: { onClose: () => void }) {
  const { t } = useAreaTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () => api.post<DeletionOutcome>('/api/me/account/delete'),
    onSuccess: async (outcome) => {
      if (outcome.status === 'deletion_pending') {
        // Resta nell'area: l'avviso fisso nasce dallo stato aggiornato.
        await queryClient.invalidateQueries({ queryKey: ['me'] });
        onClose();
        return;
      }
      // Si torna alla bacheca con l'avviso; l'utente diventa anonimo solo quando la bacheca è sullo schermo (AppLayout),
      // altrimenti la guardia dell'area riservata rimanderebbe all'accesso.
      await navigate('/', { replace: true, state: { accountDeleted: true } });
    },
  });

  return (
    <Modal title={t('deleteAccount.confirmTitle')} onClose={onClose}>
      <p>{t('deleteAccount.intro')}</p>
      {remove.error ? <Alert>{errorMessage(t, remove.error)}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={remove.isPending} onClick={() => { remove.mutate(); }}>
          {remove.isPending ? t('common.wait') : t('deleteAccount.confirm')}
        </Button>
        <Button variant="secondary" disabled={remove.isPending} onClick={onClose}>
          {t('deleteAccount.keep')}
        </Button>
      </div>
    </Modal>
  );
}

/** «Cancella il mio account»: cosa succede, poi una conferma esplicita. Con una richiesta già in attesa non si offre. */
export function DeleteAccountSection() {
  const { t } = useAreaTranslation();
  const status = useCustomerStatus();
  const [open, setOpen] = useState(false);

  if (status.isPending) return <Loading />;
  if (status.isError || status.data.status !== 'active') return null;

  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-4">
      <h2 className="text-2xl font-bold">{t('deleteAccount.title')}</h2>
      <p>{t('deleteAccount.intro')}</p>
      <ul className="list-disc pl-6">
        <li>{t('deleteAccount.futureBookings')}</li>
        <li>{t('deleteAccount.paidBookings')}</li>
        <li>{t('deleteAccount.debt')}</li>
      </ul>
      <Button variant="secondary" className="self-start" onClick={() => { setOpen(true); }}>
        {t('deleteAccount.open')}
      </Button>
      {open ? <ConfirmDeleteDialog onClose={() => { setOpen(false); }} /> : null}
    </section>
  );
}

/** Avviso fisso in tutta l'area cliente finché la cancellazione aspetta il saldo del debito. */
export function DeletionPendingNotice() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const queryClient = useQueryClient();
  const status = useCustomerStatus();
  const withdraw = useMutation({
    mutationFn: () => api.post('/api/me/account/delete/withdraw'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  });

  if (status.data?.status !== 'deletion_pending') return null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-free-bg p-4 text-free-fg shadow-card ring-1 ring-current/15 ring-inset">
      <p className="font-semibold">{t('deleteAccount.pending', { importo: format.price(status.data.deletionDebtCents ?? 0) })}</p>
      {withdraw.error ? <Alert>{errorMessage(t, withdraw.error)}</Alert> : null}
      <Button variant="secondary" className="self-start" disabled={withdraw.isPending} onClick={() => { withdraw.mutate(); }}>
        {withdraw.isPending ? t('common.wait') : t('deleteAccount.withdraw')}
      </Button>
    </div>
  );
}
