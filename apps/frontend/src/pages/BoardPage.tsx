import { DEFAULT_RULES } from '@palle/shared';
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { DayPicker } from '../components/DayPicker';
import { Loading, LoadError } from '../components/Loading';
import { activeCourts, sportColumns, type SportColumn, type SportRow } from '../lib/board';
import { errorMessage } from '../lib/errors';
import { useAvailability, usePublicInfo } from '../lib/queries';
import { BookingDialog } from './board/BookingDialog';
import { FacilityInfo } from './board/FacilityInfo';
import { SportBoard } from './board/SportBoard';

export function BoardPage() {
  const { t } = useAreaTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const availability = useAvailability();
  const info = usePublicInfo();

  const isCustomer = user?.role === 'customer';
  // Il personale guarda soltanto: la prenotazione per un cliente si fa dal gestionale.
  const canBook = user === null || isCustomer;
  // Solo i campi attivi: gli sport senza campi attivi non compaiono e i campi spenti non contano nel «da X €».
  const allCourts = availability.data?.courts;
  const infoCourts = info.data?.courts;
  const courts = useMemo(() => (allCourts ? activeCourts(allCourts, infoCourts) : undefined), [allCourts, infoCourts]);

  // I giorni da mostrare li decide il server: oggi (a Roma) più i 14 successivi.
  const dates = courts?.[0]?.days.map((d) => d.date) ?? [];
  const requestedDay = params.get('day');
  const day = dates.find((d) => d === requestedDay) ?? dates[0];

  const columns = useMemo(() => (courts && day ? sportColumns(courts, day) : []), [courts, day]);
  // Lo sport mostrato sul telefono: quello dell'indirizzo se esiste, altrimenti il primo nell'ordine della bacheca.
  const requestedSport = params.get('sport');
  const sport = (columns.find((c) => c.sport === requestedSport) ?? columns[0])?.sport;

  // Sport, campo e ora scelti vivono nell'indirizzo: così, dopo l'accesso, si torna alla finestra di conferma giusta.
  const courtId = params.get('court');
  const start = params.get('start');
  const pickedCourt = courts?.find((court) => court.courtId === courtId);
  const pickedDay = pickedCourt?.days.find((d) => d.slots.some((slot) => slot.startsAt === start));
  const pickedSlot = pickedDay?.slots.find((slot) => slot.startsAt === start);
  // Gli altri campi liberi dello stesso sport a quell'ora, dalla riga della bacheca: il dialogo li propone se il campo proposto è (o viene) preso.
  const alternatives = useMemo(() => {
    if (!courts || !pickedCourt || !pickedDay) return [];
    const row = sportColumns(courts, pickedDay.date)
      .find((c) => c.sport === pickedCourt.sport)
      ?.rows.find((r) => r.startsAt === start);
    return row?.freeCourts.filter((c) => c.courtId !== pickedCourt.courtId) ?? [];
  }, [courts, pickedCourt, pickedDay, start]);

  /** Giorno e sport mostrati, senza la fascia scelta. */
  function view(date: string | undefined, sportKey: string | undefined): Record<string, string> {
    return { ...(date ? { day: date } : {}), ...(sportKey ? { sport: sportKey } : {}) };
  }

  function chooseDay(date: string) {
    setParams(view(date, sport), { replace: true });
  }

  function chooseSport(sportKey: string) {
    setParams(view(day, sportKey), { replace: true });
  }

  // Il campo proposto è il primo libero a quell'ora (in ordine di nome).
  function pick(column: SportColumn, row: SportRow) {
    const court = row.freeCourts[0];
    if (!day || !court) return;
    const search = new URLSearchParams({ day, sport: column.sport, court: court.courtId, start: row.startsAt });
    if (user === null) {
      void navigate('/accedi', { state: { from: `/?${search.toString()}` } });
      return;
    }
    setParams(search, { replace: true });
  }

  function closeDialog() {
    setParams(view(day, sport), { replace: true });
  }

  let content;
  if (availability.isPending) {
    content = <Loading />;
  } else if (availability.isError || !courts) {
    content = (
      <LoadError
        message={errorMessage(t, availability.error)}
        retryLabel={t('common.retry')}
        onRetry={() => void availability.refetch()}
      />
    );
  } else if (!day) {
    content = <p>{t('board.noCourts')}</p>;
  } else {
    content = (
      <>
        <DayPicker dates={dates} selected={day} onSelect={chooseDay} />
        {/* key: cambiando giorno la bacheca riparte da capo, così le righe del nuovo giorno rifanno l'ingresso. */}
        {sport ? (
          <SportBoard key={day} columns={columns} selected={sport} onSelectSport={chooseSport} canBook={canBook} onPick={pick} />
        ) : (
          <p>{t('board.noCourts')}</p>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-3xl font-bold">{t('board.title')}</h1>
      {content}
      {info.data ? <FacilityInfo info={info.data} /> : null}
      {isCustomer && pickedCourt && pickedSlot ? (
        <BookingDialog
          key={`${pickedCourt.courtId}-${pickedSlot.startsAt}`}
          court={pickedCourt}
          alternatives={alternatives}
          slot={pickedSlot}
          cancellationWindowMinutes={info.data?.rules.cancellationWindowMinutes ?? DEFAULT_RULES.cancellationWindowMinutes}
          onClose={closeDialog}
        />
      ) : null}
    </div>
  );
}
