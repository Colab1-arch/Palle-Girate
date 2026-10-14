import type { StaffDisputeDto } from '@palle/shared';
import { useState } from 'react';
import { ReasonConfirmDialog } from '../../components/ReasonConfirmDialog';
import { api } from '../../lib/api';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

export type DisputeOutcome = 'accepted' | 'rejected' | 'closed';

/** Prefisso delle voci di `staff.json` di ogni esito. */
const KEY = { closed: 'close', accepted: 'accept', rejected: 'reject' } as const;

export interface DisputeResolved {
  waived: 'booking' | 'strike' | null;
}

/** Conferma della risposta a una richiesta: nota obbligatoria e, accogliendo, la scelta di condonare quanto è collegato. */
export function DisputeResolveDialog({ dispute, outcome, onClose, onDone }: {
  dispute: StaffDisputeDto;
  outcome: DisputeOutcome;
  onClose: () => void;
  onDone: (result: DisputeResolved) => void;
}) {
  const { t } = useStaffT();
  const format = useFormatters();
  const [waive, setWaive] = useState(true);
  const canWaive = outcome === 'accepted' && dispute.waivable;

  let waiveText: string | null = null;
  if (canWaive) {
    if (!waive) waiveText = t('disputes.waiveNothing');
    else if (dispute.linkKind === 'strike') waiveText = t('disputes.waiveStrike');
    else if (dispute.linkKind === 'booking' && dispute.booking) {
      const when = `${format.dayOfInstant(dispute.booking.startsAt)}, ${format.time(dispute.booking.startsAt)}, ${dispute.booking.courtName}`;
      waiveText = t('disputes.waiveBooking', { when });
    }
  }

  const name = `${dispute.customer.firstName} ${dispute.customer.lastName}`.trim();
  return (
    <ReasonConfirmDialog
      title={t(`disputes.${KEY[outcome]}Title`)}
      fieldLabel={t('reason.noteLabel')}
      missingHint={t('reason.missingNote')}
      footer={t('disputes.noteWarning')}
      confirmLabel={t(`disputes.${KEY[outcome]}Confirm`)}
      cancelLabel={t('disputes.no')}
      run={(note) =>
        api.post<DisputeResolved>(`/api/staff/disputes/${dispute.id}/resolve`, canWaive ? { outcome, note, waive } : { outcome, note })
      }
      onDone={onDone}
      onClose={onClose}
    >
      <p className="font-semibold">{name}</p>
      {canWaive ? (
        <label className="inline-flex min-h-11 items-center gap-2">
          <input type="checkbox" className="size-5" checked={waive} onChange={(event) => { setWaive(event.target.checked); }} />
          {t('disputes.waiveToo')}
        </label>
      ) : null}
      {waiveText ? <p>{waiveText}</p> : null}
    </ReasonConfirmDialog>
  );
}
