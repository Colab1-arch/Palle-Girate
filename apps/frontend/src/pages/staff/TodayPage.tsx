import { useState, type SyntheticEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { Alert } from '../../components/Alert';
import { buttonClasses } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { romeDate } from '../../lib/format';
import { handoverSearch } from '../../lib/handover';
import { useAvailability, usePublicInfo } from '../../lib/queries';
import { useAgenda, useRefreshStaff, useUnpaid } from '../../lib/staffQueries';
import { isPayable, type AgendaEntry } from '../../lib/staffTypes';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';
import { paidNotice, PayDialog, type PayTarget } from './PayDialog';
import { canRelease, ReleaseDialog } from './ReleaseDialog';
import { plateStatus, shortName, TAG_TONE } from './staffStatus';
import { useServerNow } from '../../lib/useServerNow';
import { PageTitle } from '../../components/PageTitle';

const TWO_HOURS = 2 * 60 * 60_000;

function who(entry: AgendaEntry): string {
  return entry.customerName ?? entry.label ?? '';
}

/**
 * «Oggi» (punto 6, prima schermata del gestionale, bozza `gabbiotto-oggi.html`): le cose utili per lavorare. Prima chi
 * deve pagare per andare a giocare, poi chi non si è presentato; il tabellone completo è a un clic.
 */
export function TodayPage() {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const navigate = useNavigate();
  const { user } = useAuth();
  const availability = useAvailability();
  const info = usePublicInfo();
  const now = useServerNow();
  const today = romeDate(new Date(now).toISOString());
  const agenda = useAgenda(today);
  const unpaid = useUnpaid();
  const refresh = useRefreshStaff();
  const [query, setQuery] = useState('');
  const [pay, setPay] = useState<PayTarget | null>(null);
  const [release, setRelease] = useState<AgendaEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isAdmin = user?.role === 'admin';

  function search(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = query.trim();
    void navigate(q.length > 0 ? `/gestionale/cerca?q=${encodeURIComponent(q)}` : '/gestionale/cerca');
  }

  function openPay(entry: AgendaEntry) {
    setNotice(null);
    setPay({ bookingId: entry.bookingId, summary: `${who(entry)}, ${entry.courtName}, ${format.range(entry.startsAt, entry.endsAt)}`, priceCents: entry.priceCents, customerId: entry.customerId });
  }

  const entries = (agenda.data ?? []).filter((e) => e.state === 'active');
  const startOf = (e: AgendaEntry) => new Date(e.startsAt).getTime();
  const endOf = (e: AgendaEntry) => new Date(e.endsAt).getTime();
  const toCollect = entries.filter((e) => isPayable(e) && startOf(e) > now && startOf(e) <= now + TWO_HOURS);
  const noShows = entries.filter((e) => e.customerId !== null && e.paymentState === 'due' && e.priceCents > 0 && startOf(e) <= now);
  const courts = info.data?.courts ?? availability.data?.courts ?? [];
  const debt = (unpaid.data ?? []).reduce((sum, e) => sum + e.priceCents, 0);
  const debtors = new Set((unpaid.data ?? []).map((e) => e.customerId ?? e.label)).size;

  const row = 'grid grid-cols-[56px_1fr_auto] items-center gap-2.5 rounded-[10px] bg-white py-1.5 pl-3 pr-2 text-brand';
  const small = 'inline-flex min-h-9 items-center rounded-lg border-2 px-3 text-[14.5px] font-bold';

  return (
    <>
      <PageTitle size="md" title={t('today.title')} aside={t('today.when', { day: format.dayOfDate(today), time: format.time(new Date(now).toISOString()) })} />
      <form onSubmit={search} role="search" className="grid gap-2.5 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="flex h-14 items-stretch overflow-hidden rounded-xl border-[3px] border-brand bg-white">
          <label htmlFor="oggi-cerca" className="display flex items-center bg-brand px-[18px] text-[22px] tracking-[.04em] text-cream">
            {t('today.search')}
          </label>
          <input
            id="oggi-cerca"
            value={query}
            onChange={(event) => { setQuery(event.target.value); }}
            placeholder={t('today.searchPlaceholder')}
            aria-label={t('today.searchLabel')}
            autoComplete="off"
            className="min-w-0 flex-1 px-4 text-lg font-bold outline-none placeholder:font-normal placeholder:text-[#5b6b60]"
          />
        </div>
        <Link to="/gestionale/nuovo-cliente" className={`${buttonClasses('secondary')} h-14 rounded-xl`}>{t('today.newCustomer')}</Link>
        <Link to="/gestionale/evento-speciale" className={`${buttonClasses('secondary')} h-14 rounded-xl`}>{t('today.event')}</Link>
        <Link to="/gestionale/cerca" className={`${buttonClasses()} h-14 rounded-xl`}>{t('today.bookFor')}</Link>
      </form>
      {notice ? <Alert tone="info">{notice}</Alert> : null}

      <section aria-labelledby="live" className="rounded-2xl bg-brand px-[18px] pb-4 pt-3.5 text-cream shadow-[inset_0_0_0_5px_var(--color-board)]">
        <div className="mb-3 flex items-center justify-between">
          <h2 id="live" className="display text-[22px]">{t('today.live')}</h2>
          <Link to="/gestionale/tabellone" className="display text-lg font-bold tracking-[.03em] hover:underline">{t('today.toBoard')}</Link>
        </div>
        {agenda.isPending ? <Loading /> : agenda.isError ? <Alert>{errorText(agenda.error)}</Alert> : (
          <div className="grid gap-3 md:grid-cols-5">
            {courts.map((court) => {
              const current = entries.find((e) => e.courtId === court.courtId && startOf(e) <= now && endOf(e) > now);
              const next = entries.filter((e) => e.courtId === court.courtId && startOf(e) > now).sort((a, b) => startOf(a) - startOf(b))[0];
              if (!current) {
                return (
                  <div key={court.courtId} className="pinned min-h-[128px] rounded-[10px] bg-[#123f2c] px-3.5 py-3 shadow-[inset_0_0_0_2px_rgba(251,241,214,.35)] before:!bg-cream/40">
                    <div className="display text-xl">{court.name}</div>
                    <div className="display mt-2 text-2xl text-free-bg">{t('today.free')}</div>
                    <p className="mt-0.5 text-[14.5px]">{next ? t('today.freeUntil', { time: format.time(next.startsAt), who: shortName(next) }) : t('today.freeToClose')}</p>
                  </div>
                );
              }
              const status = plateStatus(current, now);
              const problem = status === 'noShow' || status === 'unpaid';
              return (
                <div key={court.courtId} className={`pinned min-h-[128px] rounded-[10px] px-3.5 py-3 ${problem ? 'bg-busy-bg text-busy-fg shadow-[inset_5px_0_0_var(--color-busy-fg)]' : status === 'event' ? 'bg-sage text-[#0c2a1c]' : 'bg-cream text-brand'}`}>
                  <div className="display text-xl">{court.name}</div>
                  <div className="display mt-2 text-2xl normal-case">{shortName(current)}</div>
                  <p className="mt-0.5 text-[14.5px]">{format.range(current.startsAt, current.endsAt)}</p>
                  <i className={`mt-1.5 inline-block rounded px-1.5 py-0.5 text-xs font-bold not-italic ${TAG_TONE[status]}`}>
                    {status === 'paid' ? `${t('status.paid')} · ${t('status.inField')}` : t(`status.${status}`)}
                  </i>
                  {problem && isAdmin && canRelease(current, now) ? (
                    <button type="button" onClick={() => { setRelease(current); }} className={`${small} mt-2 block border-busy-fg bg-white text-busy-fg`}>
                      {t('today.release')}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr_270px]">
        <section aria-labelledby="collect" className="chosen rounded-[14px] border-[3px] px-3.5 py-3">
          <h2 id="collect" className="display mb-2.5 flex items-center gap-2.5 text-[21px]">
            {t('today.toCollect')} <span className="rounded-[20px] bg-gold px-2.5 py-0.5 font-display text-[17px] text-gold-ink">{toCollect.length}</span>
            <em className="ml-auto font-sans text-[14.5px] font-normal normal-case not-italic">{t('today.toCollectWhen')}</em>
          </h2>
          {toCollect.length === 0 ? <p className="text-[15.5px]">{t('today.noneToCollect')}</p> : null}
          <ul className="flex flex-col gap-1.5">
            {toCollect.map((e) => (
              <li key={e.bookingId} className={row}>
                <span className="font-display text-xl font-extrabold">{format.time(e.startsAt)}</span>
                <span><b>{who(e)}</b> <span className="text-[14.5px]">· {e.courtName} · {format.priceShort(e.priceCents)}</span></span>
                <button type="button" onClick={() => { openPay(e); }} className={`${small} border-brand bg-brand text-cream`} aria-label={`${t('today.collect')}: ${who(e)}, ${e.courtName}`}>
                  {t('today.collect')}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="noshows" className="rounded-[14px] border-[3px] border-brick-line bg-busy-bg px-3.5 py-3 text-busy-fg">
          <h2 id="noshows" className="display mb-2.5 flex items-center gap-2.5 text-[21px]">
            {t('today.noShows')} <span className="rounded-[20px] bg-busy-fg px-2.5 py-0.5 font-display text-[17px] text-white">{noShows.length}</span>
            <em className="ml-auto font-sans text-[14.5px] font-normal normal-case not-italic">{t('today.noShowsWhen')}</em>
          </h2>
          {noShows.length === 0 ? <p className="text-[15.5px]">{t('today.noNoShows')}</p> : null}
          <ul className="flex flex-col gap-1.5">
            {noShows.map((e) => {
              const ongoing = endOf(e) > now;
              return (
                <li key={e.bookingId} className={row}>
                  <span className="font-display text-xl font-extrabold">{format.time(e.startsAt)}</span>
                  <span><b>{shortName(e)}</b> <span className="text-[14.5px]">· {e.courtName} · {ongoing ? t('today.inProgress') : t('today.finished')}</span></span>
                  <span className="flex gap-1.5">
                    <button type="button" onClick={() => { openPay(e); }} className={`${small} border-brand bg-paper`} aria-label={`${t('today.collect')}: ${who(e)}, ${e.courtName}`}>
                      {t('today.collect')}
                    </button>
                    {isAdmin && canRelease(e, now) ? (
                      <button type="button" onClick={() => { setRelease(e); }} className={`${small} border-busy-fg bg-white text-busy-fg`}>
                        {t('today.release')}
                      </button>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-labelledby="debts" className="rounded-[14px] border-2 border-line bg-paper px-4 py-3">
          <h2 id="debts" className="display text-[21px]">{t('today.debts')}</h2>
          {debt > 0 ? (
            <>
              <p className="display mt-1.5 text-[40px] normal-case">{t('today.debtsCustomers', { count: debtors })} · {format.priceShort(debt)}</p>
              <p className="mt-1 text-[15px]">{t('today.debtsLine', { count: unpaid.data?.length ?? 0, amount: format.price(debt) })}</p>
            </>
          ) : (
            <p className="mt-1.5 text-[15.5px]">{t('today.debtsNone')}</p>
          )}
          <Link to="/gestionale/non-pagate" className={`${small} mt-2 border-brand bg-paper`}>{t('today.toUnpaid')}</Link>
        </section>
      </div>

      {pay ? (
        <PayDialog
          target={pay}
          onClose={() => { setPay(null); }}
          onPaid={(cleared) => {
            setPay(null);
            setNotice(paidNotice(t, cleared));
            void refresh();
          }}
        />
      ) : null}
      {release ? (
        <ReleaseDialog
          entry={release}
          onClose={() => { setRelease(null); }}
          onReleased={(releasedAt, andBook) => {
            setRelease(null);
            void refresh();
            if (andBook) void navigate(`/gestionale/cerca${handoverSearch({ courtId: release.courtId, startsAt: releasedAt })}`);
            else setNotice(t('release.done', { time: format.time(releasedAt) }));
          }}
        />
      ) : null}
    </>
  );
}
