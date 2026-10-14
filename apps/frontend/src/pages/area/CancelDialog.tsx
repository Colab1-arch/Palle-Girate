import { DEFAULT_RULES } from '@palle/shared';
import { useMutation } from '@tanstack/react-query';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { usePublicInfo, useRefreshAfterBookingChange } from '../../lib/queries';
import type { CustomerBooking } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

interface CancelDialogProps {
  booking: CustomerBooking;
  onClose: () => void;
  /** `late` quando l'importo resta comunque dovuto. */
  onCancelled: (kind: 'free' | 'late') => void;
}

/** Conferma della cancellazione: dice prima se è gratuita o tardiva (l'importo resta dovuto). */
export function CancelDialog({ booking, onClose, onCancelled }: CancelDialogProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const info = usePublicInfo();
  const refresh = useRefreshAfterBookingChange();
  const cancel = useMutation({
    mutationFn: () => api.post<{ kind: 'free' | 'late' }>(`/api/me/bookings/${booking.id}/cancel`),
    onSuccess: (result) => {
      void refresh();
      onCancelled(result.kind);
    },
  });

  const late = booking.cancellation === 'late';
  const windowMinutes = info.data?.rules.cancellationWindowMinutes ?? DEFAULT_RULES.cancellationWindowMinutes;

  return (
    <Modal title={t('cancel.title')} onClose={onClose}>
      <p className="font-semibold">
        {booking.courtName}, {format.dayOfInstant(booking.startsAt)}, {format.range(booking.startsAt, booking.endsAt)}
      </p>
      <p>
        {late
          ? t('cancel.late', { time: format.duration(windowMinutes), price: format.price(booking.priceCents) })
          : t('cancel.free')}
      </p>
      {cancel.error ? <Alert>{errorMessage(t, cancel.error)}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={cancel.isPending} onClick={() => { cancel.mutate(); }}>
          {cancel.isPending ? t('common.wait') : t('cancel.confirm')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('cancel.keep')}
        </Button>
      </div>
    </Modal>
  );
}
