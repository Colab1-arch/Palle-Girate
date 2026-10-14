import { useState } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Loading } from '../../../components/Loading';
import { TextField } from '../../../components/fields';
import { api } from '../../../lib/api';
import { useAdminSettings } from '../../../lib/staffQueries';
import type { AdminSettings, SettingsSaved } from '../../../lib/staffTypes';
import { useStaffT } from '../../../lib/useStaffT';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Esito del salvataggio: la conferma e, se serve, l'avviso sulle prenotazioni rimaste fuori orario. */
interface Saved {
  message: string;
  warning: string | null;
}

function HoursForm({ hours, onSaved }: { hours: AdminSettings['hours']; onSaved: (saved: Saved) => void }) {
  const { t } = useStaffT();
  const [open, setOpen] = useState(hours.open);
  const [close, setClose] = useState(hours.close);
  const [bad, setBad] = useState<ReadonlySet<string>>(new Set());
  const [confirm, setConfirm] = useState<AdminSettings['hours'] | null>(null);

  function review() {
    const problems = new Set<string>();
    if (!HHMM.test(open)) problems.add('open');
    if (!HHMM.test(close)) problems.add('close');
    else if (HHMM.test(open) && close <= open) problems.add('closeOrder');
    setBad(problems);
    if (problems.size === 0) setConfirm({ open, close });
  }

  const closeError = bad.has('close') ? t('form.invalid') : bad.has('closeOrder') ? t('hours.closeInvalid') : undefined;

  return (
    <>
      <form
        className="flex max-w-xl flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          review();
        }}
      >
        <TextField
          label={t('hours.open')}
          type="time"
          value={open}
          error={bad.has('open') ? t('form.invalid') : undefined}
          onChange={(event) => { setOpen(event.target.value); }}
        />
        <TextField label={t('hours.close')} type="time" value={close} error={closeError} onChange={(event) => { setClose(event.target.value); }} />
        <Button type="submit" className="self-start">
          {t('hours.save')}
        </Button>
      </form>
      {confirm ? (
        <ConfirmDialog
          title={t('hours.confirmTitle')}
          confirmLabel={t('hours.confirm')}
          cancelLabel={t('hours.back')}
          run={() => api.patch<SettingsSaved>('/api/admin/settings', { hours: confirm })}
          onDone={(result) => {
            setConfirm(null);
            const outside = result.bookingsOutsideHours.length;
            onSaved({ message: t('hours.done'), warning: outside > 0 ? t('hours.outside', { count: outside }) : null });
          }}
          onClose={() => { setConfirm(null); }}
        >
          <p className="text-xl font-bold">{t('hours.confirmText', { open: confirm.open, close: confirm.close })}</p>
        </ConfirmDialog>
      ) : null}
    </>
  );
}

/** Orari di apertura (solo admin). Le prenotazioni già fatte fuori dal nuovo orario restano: l'avviso dice quante sono. */
export function HoursPage() {
  const { t, errorText } = useStaffT();
  const settings = useAdminSettings();
  const [notice, setNotice] = useState<Saved | null>(null);

  let body;
  if (settings.isPending) {
    body = <Loading />;
  } else if (settings.isError) {
    body = <Alert>{errorText(settings.error)}</Alert>;
  } else {
    const { hours } = settings.data;
    body = <HoursForm key={`${hours.open}-${hours.close}`} hours={hours} onSaved={setNotice} />;
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('hours.title')}</h2>
      <p>{t('hours.intro')}</p>
      {notice ? <Alert tone="info">{notice.message}</Alert> : null}
      {notice?.warning ? <Alert>{notice.warning}</Alert> : null}
      {body}
    </>
  );
}
