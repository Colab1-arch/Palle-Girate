import type { StaffDisputeDto } from '@palle/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { useDisputes, type DisputeScope } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { DisputeResolveDialog, type DisputeOutcome, type DisputeResolved } from './DisputeResolveDialog';

interface Target {
  dispute: StaffDisputeDto;
  outcome: DisputeOutcome;
}

/** Contestazioni e richieste di aiuto dei clienti: la reception chiude le richieste di aiuto, solo l'admin decide le contestazioni. */
export function DisputesPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [scope, setScope] = useState<DisputeScope>('open');
  const disputes = useDisputes(scope);
  const [target, setTarget] = useState<Target | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function resolved(outcome: DisputeOutcome, result: DisputeResolved) {
    setTarget(null);
    const base = t(`disputes.${outcome}`);
    setNotice(result.waived ? `${base} ${t(result.waived === 'booking' ? 'disputes.waivedBooking' : 'disputes.waivedStrike')}` : base);
  }

  function actions(dispute: StaffDisputeDto, label: string) {
    if (dispute.status !== 'open') return null;
    const open = (outcome: DisputeOutcome) => () => {
      setNotice(null);
      setTarget({ dispute, outcome });
    };
    if (dispute.type === 'support') {
      return (
        <Button aria-label={`${t('disputes.close')}: ${label}`} onClick={open('closed')}>
          {t('disputes.close')}
        </Button>
      );
    }
    if (!isAdmin) return <p className="font-semibold">{t('disputes.adminDecides')}</p>;
    return (
      <div className="flex flex-wrap gap-2">
        <Button aria-label={`${t('disputes.accept')}: ${label}`} onClick={open('accepted')}>
          {t('disputes.accept')}
        </Button>
        <Button variant="secondary" aria-label={`${t('disputes.reject')}: ${label}`} onClick={open('rejected')}>
          {t('disputes.reject')}
        </Button>
      </div>
    );
  }

  let body;
  if (disputes.isPending) {
    body = <Loading />;
  } else if (disputes.isError) {
    body = <Alert>{errorText(disputes.error)}</Alert>;
  } else if (disputes.data.length === 0) {
    body = <p>{scope === 'open' ? t('disputes.emptyOpen') : t('disputes.empty')}</p>;
  } else {
    body = (
      <ul aria-label={t('disputes.title')} className="flex flex-col gap-2">
        {disputes.data.map((dispute) => {
          const name = `${dispute.customer.firstName} ${dispute.customer.lastName}`.trim();
          const created = `${format.dayOfInstant(dispute.createdAt)}, ${format.time(dispute.createdAt)}`;
          const label = `${t(`disputes.type.${dispute.type}`)}, ${name}, ${created}`;
          return (
            <li key={dispute.id} className="flex flex-col gap-2 rounded-2xl bg-surface shadow-card ring-1 ring-line/10 p-3">
              <p className="text-lg font-bold">
                {t(`disputes.type.${dispute.type}`)} · {t(`disputes.status.${dispute.status}`)}
              </p>
              <p>{created}</p>
              <p>
                <Link to={`/gestionale/clienti/${dispute.customer.id}`} className="font-semibold underline">
                  {name}
                </Link>
              </p>
              {dispute.booking ? (
                <p>
                  {t('disputes.booking', {
                    when: `${dispute.booking.courtName}, ${format.dayOfInstant(dispute.booking.startsAt)}, ${format.time(dispute.booking.startsAt)}`,
                  })}
                </p>
              ) : null}
              <p className="whitespace-pre-line">{dispute.message ?? t('disputes.messageDeleted')}</p>
              {dispute.resolutionNote ? <p className="font-semibold">{t('disputes.answer', { note: dispute.resolutionNote })}</p> : null}
              {actions(dispute, label)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('disputes.title')}</h2>
      <p>{t('disputes.help')}</p>
      <div role="group" aria-label={t('disputes.filter')} className="flex flex-wrap gap-2">
        {(['open', 'all'] as const).map((value) => (
          <Button key={value} variant={scope === value ? 'primary' : 'secondary'} aria-pressed={scope === value} onClick={() => { setScope(value); }}>
            {t(`disputes.${value}`)}
          </Button>
        ))}
      </div>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {body}
      {target ? (
        <DisputeResolveDialog
          dispute={target.dispute}
          outcome={target.outcome}
          onClose={() => { setTarget(null); }}
          onDone={(result) => { resolved(target.outcome, result); }}
        />
      ) : null}
    </>
  );
}
