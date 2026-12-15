import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { Loading, LoadError } from '../components/Loading';
import { Modal } from '../components/Modal';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useAvailability, usePublicInfo, useRefreshAfterBookingChange } from '../lib/queries';
import { useFormatters } from '../lib/useFormatters';
import { StartPicker, type PickerValue } from './board/StartPicker';
import { useServerNow } from '../lib/useServerNow';
import { PageTitle } from '../components/PageTitle';

const DEFAULT_HOURS = { open: '08:00', close: '23:00' };

/** «Prenota» (punto 3, bozza `prenota-passi.html`): campo → giorno → orario d'inizio, con il riepilogo in fondo. */
export function BookPage() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const availability = useAvailability();
  const info = usePublicInfo();
  const refresh = useRefreshAfterBookingChange();
  const courts = availability.data?.courts ?? [];
  const dates = courts[0]?.days.map((d) => d.date) ?? [];
  const now = useServerNow();
  const [value, setValue] = useState<PickerValue>({ courtId: null, date: null, startsAt: null });
  const [done, setDone] = useState<{ court: string; startsAt: string; endsAt: string } | null>(null);
  const court = courts.find((c) => c.courtId === value.courtId);
  const date = value.date ?? dates[0] ?? null;
  const endsAt = court && value.startsAt ? new Date(new Date(value.startsAt).getTime() + court.slotMinutes * 60_000).toISOString() : null;

  const book = useMutation({
    mutationFn: () => api.post('/api/me/bookings', { courtId: value.courtId, startsAt: value.startsAt }),
    onSuccess: () => {
      if (court && value.startsAt && endsAt) setDone({ court: court.name, startsAt: value.startsAt, endsAt });
      setValue({ courtId: value.courtId, date: value.date, startsAt: null });
    },
    onSettled: () => {
      void refresh();
    },
  });

  let body;
  if (availability.isPending) body = <Loading />;
  else if (availability.isError) {
    body = <LoadError message={errorMessage(t, availability.error)} retryLabel={t('common.retry')} onRetry={() => void availability.refetch()} />;
  } else {
    body = (
      <StartPicker
        layout="columns"
        courts={courts}
        dates={dates}
        hours={info.data?.hours ?? DEFAULT_HOURS}
        now={now}
        value={{ ...value, date }}
        onChange={(next) => {
          book.reset();
          setValue(next);
        }}
        footer={
          <>
            {book.error ? <Alert>{errorMessage(t, book.error)}</Alert> : null}
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-brand py-3 pl-[18px] pr-3.5 text-cream">
              {court && value.startsAt && endsAt ? (
                <div>
                  <span className="font-display text-[26px] font-extrabold">
                    {format.dayShort(date ?? '')} · {format.range(value.startsAt, endsAt)}
                  </span>
                  <span className="ml-3.5 text-lg font-bold">{t('picker.summary', { court: court.name, price: format.priceShort(court.priceCents) })}</span>
                </div>
              ) : (
                <span className="font-bold opacity-80">{t('picker.time')}…</span>
              )}
              <Button variant="gold" disabled={!court || !value.startsAt || book.isPending} onClick={() => { book.mutate(); }}>
                {book.isPending ? t('common.wait') : t('book.action')}
              </Button>
            </div>
          </>
        }
      />
    );
  }

  const cancelWindow = info.data?.rules.cancellationWindowMinutes ?? 120;
  return (
    <div className="flex flex-col gap-4">
      <PageTitle title={t('book.title')} kicker={t('book.kicker')} />
      {body}
      {done ? (
        <Modal title={t('booking.doneTitle')} onClose={() => { setDone(null); }}>
          <Alert tone="info">{t('booking.doneText', { court: done.court, day: format.dayOfInstant(done.startsAt), time: format.range(done.startsAt, done.endsAt) })}</Alert>
          <p>{t('booking.freeCancel', { time: format.duration(cancelWindow) })}</p>
          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Link to="/area" className={buttonClasses()}>
              {t('booking.goToMine')}
            </Link>
            <Button variant="secondary" onClick={() => { setDone(null); }}>
              {t('booking.close')}
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
