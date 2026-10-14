import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { DayPicker } from '../../components/DayPicker';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { api } from '../../lib/api';
import { errorMessage } from '../../lib/errors';
import { romeDate } from '../../lib/format';
import { useAvailability, useRefreshAfterBookingChange } from '../../lib/queries';
import type { BoardCourt, BoardSlot, CustomerBooking } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';

interface MoveDialogProps {
  booking: CustomerBooking;
  onClose: () => void;
  onMoved: () => void;
}

interface Choice {
  court: BoardCourt;
  slot: BoardSlot;
}

/** Spostamento in due passi: nuovo giorno e nuova fascia, poi conferma. */
export function MoveDialog({ booking, onClose, onMoved }: MoveDialogProps) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const availability = useAvailability();
  const refresh = useRefreshAfterBookingChange();
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);
  const move = useMutation({
    mutationFn: ({ court, slot }: Choice) =>
      api.post(`/api/me/bookings/${booking.id}/modify`, { courtId: court.courtId, startsAt: new Date(slot.startsAt).toISOString() }),
    onSuccess: () => {
      void refresh();
      onMoved();
    },
  });

  const courts = availability.data?.courts ?? [];
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const current = romeDate(booking.startsAt);
  const day = pickedDay ?? (dates.includes(current) ? current : dates[0]);

  if (choice) {
    return (
      <Modal title={t('move.confirmTitle')} onClose={onClose}>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="font-semibold">{t('move.from')}</dt>
          <dd>
            {booking.courtName}, {format.dayOfInstant(booking.startsAt)}, {format.range(booking.startsAt, booking.endsAt)}
          </dd>
          <dt className="font-semibold">{t('move.to')}</dt>
          <dd>
            {choice.court.name}, {format.dayOfInstant(choice.slot.startsAt)}, {format.range(choice.slot.startsAt, choice.slot.endsAt)}
          </dd>
          <dt className="font-semibold">{t('booking.price')}</dt>
          <dd>{format.price(choice.court.priceCents)}</dd>
        </dl>
        {move.error ? <Alert>{errorMessage(t, move.error)}</Alert> : null}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button disabled={move.isPending} onClick={() => { move.mutate(choice); }}>
            {move.isPending ? t('common.wait') : t('move.confirm')}
          </Button>
          <Button
            variant="secondary"
            disabled={move.isPending}
            onClick={() => {
              move.reset();
              setChoice(null);
            }}
          >
            {t('move.another')}
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={t('move.title')} onClose={onClose}>
      <p>{t('move.intro')}</p>
      {availability.isPending ? <Loading /> : null}
      {availability.isError ? <Alert>{errorMessage(t, availability.error)}</Alert> : null}
      {day ? (
        <>
          <DayPicker dates={dates} selected={day} onSelect={setPickedDay} />
          <FreeSlots courts={courts} date={day} onChoose={(court, slot) => { setChoice({ court, slot }); }} />
        </>
      ) : null}
      <Button variant="secondary" onClick={onClose}>
        {t('booking.back')}
      </Button>
    </Modal>
  );
}

function FreeSlots({ courts, date, onChoose }: { courts: readonly BoardCourt[]; date: string; onChoose: (court: BoardCourt, slot: BoardSlot) => void }) {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const withFree = courts
    .map((court) => ({ court, slots: (court.days.find((d) => d.date === date)?.slots ?? []).filter((slot) => slot.status === 'free') }))
    .filter(({ slots }) => slots.length > 0);

  if (withFree.length === 0) return <p>{t('move.noFree')}</p>;
  return (
    <div className="flex flex-col gap-3">
      {withFree.map(({ court, slots }) => (
        <section key={court.courtId} className="flex flex-col gap-2">
          <h3 className="text-lg font-bold">
            {court.name} <span className="font-normal">({format.price(court.priceCents)})</span>
          </h3>
          <ul className="flex flex-wrap gap-2">
            {slots.map((slot) => (
              <li key={slot.startsAt}>
                <Button
                  variant="secondary"
                  aria-label={`${court.name}, ${format.range(slot.startsAt, slot.endsAt)}`}
                  onClick={() => { onChoose(court, slot); }}
                >
                  {format.range(slot.startsAt, slot.endsAt)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
