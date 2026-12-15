import { useState } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { DayPicker } from '../../components/DayPicker';
import { Loading } from '../../components/Loading';
import { Modal } from '../../components/Modal';
import { ReasonConfirmDialog } from '../../components/ReasonConfirmDialog';
import { api } from '../../lib/api';
import { useAvailability } from '../../lib/queries';
import type { BoardCourt, BoardSlot } from '../../lib/types';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { AvailabilityTable } from '../board/AvailabilityTable';

interface Choice {
  court: BoardCourt;
  slot: BoardSlot;
}

/** Spostamento straordinario dell'admin (M7): si sceglie una fascia libera di qualunque campo, poi si scrive il motivo. */
export function AdminMoveDialog({ bookingId, onClose, onMoved }: { bookingId: string; onClose: () => void; onMoved: () => void }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const availability = useAvailability();
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [choice, setChoice] = useState<Choice | null>(null);

  if (choice) {
    return (
      <ReasonConfirmDialog
        title={t('adminMove.confirmTitle')}
        fieldLabel={t('reason.reasonLabel')}
        missingHint={t('reason.missingReason')}
        confirmLabel={t('adminMove.confirm')}
        cancelLabel={t('adminMove.another')}
        run={(reason) => api.post(`/api/staff/bookings/${bookingId}/admin-move`, { courtId: choice.court.courtId, startsAt: new Date(choice.slot.startsAt).toISOString(), reason })}
        onDone={onMoved}
        onClose={() => { setChoice(null); }}
      >
        <p>
          {choice.court.name}, {format.dayOfInstant(choice.slot.startsAt)}, {format.range(choice.slot.startsAt, choice.slot.endsAt)}
        </p>
      </ReasonConfirmDialog>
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
    <Modal title={t('adminMove.title')} wide onClose={onClose}>
      <p>{t('adminMove.intro')}</p>
      {content}
      <Button variant="secondary" onClick={onClose}>
        {t('common.close')}
      </Button>
    </Modal>
  );
}
