import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../../lib/api';
import type { BookingDetail } from '../../lib/staffTypes';
import { useStaffT } from '../../lib/useStaffT';
import { MoveWindow, type MoveChoice } from '../board/MoveWindow';

interface AdminMoveDialogProps {
  bookingId: string;
  booking: BookingDetail['booking'];
  courtName: string;
  customerName?: string | undefined;
  onClose: () => void;
  onMoved: () => void;
}

/**
 * Spostamento straordinario dell'admin (M7, bozza `sposta-admin.html`): come «Sposta» del socio, ma il prezzo resta
 * quello originale, anche una prenotazione pagata si sposta e il motivo è obbligatorio (lo vede il cliente).
 */
export function AdminMoveDialog({ bookingId, booking, courtName, customerName, onClose, onMoved }: AdminMoveDialogProps) {
  const { t, errorText } = useStaffT();
  const reasonId = useId();
  const [reason, setReason] = useState('');
  const move = useMutation({
    mutationFn: ({ court, slot }: MoveChoice) =>
      api.post(`/api/staff/bookings/${bookingId}/admin-move`, { courtId: court.courtId, startsAt: new Date(slot.startsAt).toISOString(), reason: reason.trim() }),
    onSuccess: onMoved,
  });
  return (
    <MoveWindow
      title={t('adminMove.title')}
      subtitle={customerName}
      source={{
        courtId: booking.courtId, courtName, startsAt: booking.startsAt, endsAt: booking.endsAt, priceCents: booking.priceCents,
        tag: booking.paymentState === 'paid' ? t('adminMove.paid') : undefined,
      }}
      keepPrice
      keepPriceText={t('adminMove.keepPrice')}
      confirmLabel={t('adminMove.go')}
      pending={move.isPending}
      error={move.error ? errorText(move.error) : null}
      canConfirm={reason.trim().length > 0}
      onChange={() => { move.reset(); }}
      extra={
        <div className="flex flex-col gap-1.5">
          <label htmlFor={reasonId} className="kicker">
            {t('reason.reasonLabel')} <span className="font-normal normal-case tracking-normal text-gold-dark">· {t('adminMove.reasonHint')}</span>
          </label>
          <input
            id={reasonId}
            value={reason}
            maxLength={500}
            onChange={(event) => { setReason(event.target.value); }}
            className="min-h-11 rounded-[10px] border-2 border-brand bg-white px-3 font-bold"
          />
        </div>
      }
      onConfirm={(choice) => { move.mutate(choice); }}
      onClose={onClose}
    />
  );
}
