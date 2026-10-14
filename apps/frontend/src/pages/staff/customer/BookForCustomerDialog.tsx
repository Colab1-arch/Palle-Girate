import { useState } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DayPicker } from '../../../components/DayPicker';
import { Loading } from '../../../components/Loading';
import { Modal } from '../../../components/Modal';
import { api } from '../../../lib/api';
import { useAvailability } from '../../../lib/queries';
import type { BoardCourt, BoardSlot } from '../../../lib/types';
import { useFormatters } from '../../../lib/useFormatters';
import { useStaffT } from '../../../lib/useStaffT';
import { AvailabilityTable } from '../../board/AvailabilityTable';

interface Choice {
  court: BoardCourt;
  slot: BoardSlot;
}

/** Prenotazione fatta dalla reception per un cliente: si sceglie la fascia libera, poi si conferma. */
export function BookForCustomerDialog({ customerId, customerName, onClose, onBooked }: {
  customerId: string;
  customerName: string;
  onClose: () => void;
  onBooked: (choice: Choice) => void;
}) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const availability = useAvailability();
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);

  if (choice) {
    return (
      <ConfirmDialog
        title={t('book.confirmTitle')}
        confirmLabel={t('book.confirm')}
        cancelLabel={t('book.another')}
        run={() => api.post('/api/staff/bookings', { courtId: choice.court.courtId, startsAt: new Date(choice.slot.startsAt).toISOString(), customerId })}
        onDone={() => { onBooked(choice); }}
        onClose={() => { setChoice(null); }}
      >
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="font-semibold">{t('book.customer')}</dt>
          <dd>{customerName}</dd>
          <dt className="font-semibold">{t('book.court')}</dt>
          <dd>{choice.court.name}</dd>
          <dt className="font-semibold">{t('book.when')}</dt>
          <dd>
            {format.dayOfInstant(choice.slot.startsAt)}, {format.range(choice.slot.startsAt, choice.slot.endsAt)}
          </dd>
          <dt className="font-semibold">{t('book.price')}</dt>
          <dd>{format.price(choice.court.priceCents)}</dd>
        </dl>
      </ConfirmDialog>
    );
  }

  const courts = availability.data?.courts ?? [];
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const day = pickedDay ?? dates[0];

  let content;
  if (availability.isPending) {
    content = <Loading />;
  } else if (availability.isError) {
    content = <Alert>{errorText(availability.error)}</Alert>;
  } else if (!day) {
    content = <p>{t('book.noCourts')}</p>;
  } else {
    content = (
      <>
        <DayPicker dates={dates} selected={day} onSelect={setPickedDay} />
        <AvailabilityTable courts={courts} date={day} canBook onPick={(court, slot) => { setChoice({ court, slot }); }} />
      </>
    );
  }

  return (
    <Modal title={t('book.title', { name: customerName })} wide onClose={onClose}>
      <p>{t('book.intro')}</p>
      {content}
      <Button variant="secondary" onClick={onClose}>
        {t('common.close')}
      </Button>
    </Modal>
  );
}
