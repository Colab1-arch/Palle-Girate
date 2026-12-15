import { DEFAULT_RULES } from '@palle/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { Alert } from '../components/Alert';
import { Button, buttonClasses } from '../components/Button';
import { DayPicker } from '../components/DayPicker';
import { Loading, LoadError } from '../components/Loading';
import { Modal } from '../components/Modal';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { useAvailability, useCustomerBookings, usePublicInfo, useRefreshAfterBookingChange } from '../lib/queries';
import type { BoardCourt } from '../lib/types';
import { useFormatters } from '../lib/useFormatters';
import { BoardTimeline, type Pick } from './board/BoardTimeline';
import { FacilityInfo } from './board/FacilityInfo';
import { MyMatches } from './board/MyMatches';
import { useServerNow } from '../lib/useServerNow';
import { PageTitle } from '../components/PageTitle';

const DEFAULT_HOURS = { open: '08:00', close: '23:00' };

/** Bacheca (punto 7, prima schermata del socio): il tabellone del giorno, da cui si prenota con un clic. */
export function BoardPage() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const availability = useAvailability();
  const info = usePublicInfo();
  const isCustomer = user?.role === 'customer';
  const upcoming = useCustomerBookings('upcoming', isCustomer);
  const myBookings = isCustomer ? (upcoming.data ?? []) : [];
  const refresh = useRefreshAfterBookingChange();
  const [done, setDone] = useState<{ court: string; startsAt: string; endsAt: string } | null>(null);

  // Il personale guarda soltanto: la prenotazione per un cliente si fa dal gestionale.
  const canBook = user === null || isCustomer;
  const courts = availability.data?.courts;
  const now = useServerNow();

  // I giorni da mostrare li decide il server: oggi (a Roma) più i 14 successivi.
  const dates = courts?.[0]?.days.map((d) => d.date) ?? [];
  const requestedDay = params.get('day');
  const day = dates.find((d) => d === requestedDay) ?? dates[0];

  // La scelta vive nell'indirizzo: così, dopo l'accesso, si torna alla finestrella giusta.
  const courtId = params.get('court');
  const start = params.get('start');
  const pick: Pick | null = courtId && start ? { courtId, startsAt: start } : null;
  // Se l'orario scelto non è più libero (preso da altri), l'errore si legge sopra il tabellone: la finestrella sparisce.
  const pickStillFree = pick !== null && day !== undefined && (courts?.find((c) => c.courtId === pick.courtId)?.days.find((d) => d.date === day)?.starts.includes(pick.startsAt) ?? false);

  function clearPick() {
    setParams(day ? { day } : {}, { replace: true });
  }

  const book = useMutation({
    mutationFn: (input: { court: BoardCourt; startsAt: string }) =>
      api.post('/api/me/bookings', { courtId: input.court.courtId, startsAt: new Date(input.startsAt).toISOString() }),
    onSuccess: (_data, input) => {
      const endsAt = new Date(new Date(input.startsAt).getTime() + input.court.slotMinutes * 60_000).toISOString();
      setDone({ court: input.court.name, startsAt: input.startsAt, endsAt });
      clearPick();
    },
    onSettled: () => {
      void refresh();
    },
  });

  const bookError = book.error ? errorMessage(t, book.error) : null;

  function chooseDay(date: string) {
    book.reset();
    setParams({ day: date }, { replace: true });
  }

  function choose(next: Pick) {
    if (!day) return;
    book.reset();
    setParams(new URLSearchParams({ day, court: next.courtId, start: next.startsAt }), { replace: true });
  }

  function confirm(court: BoardCourt, startsAt: string) {
    if (user === null) {
      if (!day) return;
      const search = new URLSearchParams({ day, court: court.courtId, start: startsAt });
      void navigate('/accedi', { state: { from: `/?${search.toString()}` } });
      return;
    }
    book.mutate({ court, startsAt });
  }

  // Primo accesso (spec §6.2): finché il socio non ha letto l'informativa resta sulla pagina che la mostra.
  if (isCustomer && user.privacyPending) return <Navigate to="/area" replace />;

  let content;
  if (availability.isPending) {
    content = <Loading />;
  } else if (availability.isError || !courts) {
    content = (
      <LoadError message={errorMessage(t, availability.error)} retryLabel={t('common.retry')} onRetry={() => void availability.refetch()} />
    );
  } else if (!day) {
    content = <p>{t('board.noCourts')}</p>;
  } else {
    content = (
      <>
        <DayPicker dates={dates} selected={day} onSelect={chooseDay} />
        {bookError && !pickStillFree ? <Alert>{bookError}</Alert> : null}
        <BoardTimeline
          courts={courts}
          date={day}
          now={now}
          hours={info.data?.hours ?? DEFAULT_HOURS}
          mine={myBookings.filter((b) => b.state === 'active')}
          canBook={canBook}
          guest={user === null}
          pick={pick}
          busy={book.isPending}
          error={pickStillFree ? bookError : null}
          onPick={choose}
          onClear={clearPick}
          onBook={confirm}
        />
      </>
    );
  }

  const today = dates[0];
  const title = day && day !== today ? t('board.titleDay', { day: format.dayOfDate(day) }) : t('board.titleToday');
  const cancelWindow = info.data?.rules.cancellationWindowMinutes ?? DEFAULT_RULES.cancellationWindowMinutes;
  let hint = '';
  if (canBook) hint = user === null ? t('board.hintGuest') : t('board.hint');
  // Al telefono la finestrella è un foglio fisso in basso: lo spazio in fondo lascia leggere anche la fine della pagina.
  const sheetSpace = pickStillFree ? ' max-lg:pb-40' : '';
  return (
    <div className={`${isCustomer ? 'grid items-start gap-7 xl:grid-cols-[1fr_250px]' : 'flex flex-col gap-4'}${sheetSpace}`}>
      <div className="flex min-w-0 flex-col gap-3">
        <PageTitle title={title} kicker={[day ? format.dayOfDate(day) : '', hint].filter(Boolean).join(' · ')} />
        {content}
        {info.data ? <FacilityInfo info={info.data} /> : null}
      </div>
      {isCustomer && today ? (
        <MyMatches bookings={myBookings} maxActive={info.data?.rules.maxActiveBookings ?? DEFAULT_RULES.maxActiveBookings} today={today} />
      ) : null}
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
