import { useMutation } from '@tanstack/react-query';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { useRefreshAfterBookingChange } from '../../lib/queries';
import type { CustomerBooking } from '../../lib/types';
import { MoveWindow, type MoveChoice } from '../board/MoveWindow';

interface MoveDialogProps {
  booking: CustomerBooking;
  onClose: () => void;
  onMoved: () => void;
}

/** «Sposta prenotazione» (punto 2): la finestra si vede tutta, mostra «Adesso» e «Diventa» e i tre passi compatti. */
export function MoveDialog({ booking, onClose, onMoved }: MoveDialogProps) {
  const { t } = useAreaTranslation();
  const refresh = useRefreshAfterBookingChange();
  const move = useMutation({
    mutationFn: ({ court, slot }: MoveChoice) =>
      api.post(`/api/me/bookings/${booking.id}/modify`, { courtId: court.courtId, startsAt: new Date(slot.startsAt).toISOString() }),
    onSuccess: () => {
      void refresh();
      onMoved();
    },
  });
  return (
    <MoveWindow
      title={t('move.title')}
      source={{ courtId: booking.courtId, courtName: booking.courtName, startsAt: booking.startsAt, endsAt: booking.endsAt, priceCents: booking.priceCents }}
      confirmLabel={t('move.go')}
      pending={move.isPending}
      error={move.error ? errorMessage(t, move.error) : null}
      onChange={() => { move.reset(); }}
      onConfirm={(choice) => { move.mutate(choice); }}
      onClose={onClose}
    />
  );
}
