import { useMutation } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button, buttonClasses } from '../../components/Button';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useRefreshAfterBookingChange } from '../../lib/queries';
import type { BoardCourt, BoardSlot } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

interface BookingDialogProps {
  court: BoardCourt;
  slot: BoardSlot;
  cancellationWindowMinutes: number;
  onClose: () => void;
}

/** Riepilogo e conferma esplicita prima di prenotare (D21). */
export function BookingDialog({ court, slot, cancellationWindowMinutes, onClose }: BookingDialogProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const refresh = useRefreshAfterBookingChange();
  const book = useMutation({
    mutationFn: () => api.post('/api/me/bookings', { courtId: court.courtId, startsAt: new Date(slot.startsAt).toISOString() }),
    onSettled: () => {
      void refresh();
    },
  });

  const day = format.dayOfInstant(slot.startsAt);
  const range = format.range(slot.startsAt, slot.endsAt);
  const freeCancel = t('booking.freeCancel', { time: format.duration(cancellationWindowMinutes) });

  if (book.isSuccess) {
    return (
      <Modal title={t('booking.doneTitle')} onClose={onClose}>
        <Alert tone="info">{t('booking.doneText', { court: court.name, day, time: range })}</Alert>
        <p>{freeCancel}</p>
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Link to="/area" className={buttonClasses()}>
            {t('booking.goToMine')}
          </Link>
          <Button variant="secondary" onClick={onClose}>
            {t('booking.close')}
          </Button>
        </div>
      </Modal>
    );
  }

  const taken = slot.status !== 'free';
  return (
    <Modal title={t('booking.title')} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="font-semibold">{t('booking.court')}</dt>
        <dd>{court.name}</dd>
        <dt className="font-semibold">{t('booking.day')}</dt>
        <dd>{day}</dd>
        <dt className="font-semibold">{t('booking.time')}</dt>
        <dd>{range}</dd>
        <dt className="font-semibold">{t('booking.price')}</dt>
        <dd>{format.price(court.priceCents)}</dd>
      </dl>
      <p>{freeCancel}</p>
      <p>{t('booking.payAtDesk')}</p>
      {book.error ? <Alert>{errorMessage(t, book.error)}</Alert> : taken ? <Alert>{t('booking.unavailable')}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={book.isPending || taken} onClick={() => { book.mutate(); }}>
          {book.isPending ? t('common.wait') : t('booking.confirm')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('booking.back')}
        </Button>
      </div>
    </Modal>
  );
}
