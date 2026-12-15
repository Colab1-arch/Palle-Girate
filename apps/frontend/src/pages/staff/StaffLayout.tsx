import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { useFeature } from '../../features/FeaturesContext';
import type { FeatureName } from '@palle/shared';
import { useDisputes } from '../../lib/staffQueries';
import { useStaffT } from '../../lib/useStaffT';

interface MenuItem {
  to: string;
  key: string;
  end: boolean;
  /** Se c'è, la voce compare solo con quella funzione accesa. */
  feature?: FeatureName;
}

// Punto 5: «Oggi» è la prima schermata; nuovo cliente ed evento si aprono da «Oggi» e da «Clienti».
const ITEMS: readonly MenuItem[] = [
  { to: '/gestionale', key: 'today', end: true },
  { to: '/gestionale/tabellone', key: 'board', end: false },
  { to: '/gestionale/cerca', key: 'customers', end: false },
  { to: '/gestionale/chiudi-campo', key: 'closure', end: false, feature: 'closures' },
  { to: '/gestionale/non-pagate', key: 'unpaid', end: false },
  { to: '/gestionale/rimborsi', key: 'refunds', end: false },
  { to: '/gestionale/richieste', key: 'disputes', end: false, feature: 'disputes' },
];

/** Voci riservate all'admin (il server controlla comunque ogni richiesta). */
const ADMIN_ITEMS: readonly MenuItem[] = [
  { to: '/gestionale/prezzi', key: 'prices', end: false, feature: 'price_hours' },
  { to: '/gestionale/orari', key: 'hours', end: false, feature: 'price_hours' },
  { to: '/gestionale/account', key: 'accounts', end: false, feature: 'reception' },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-[10px] px-3.5 font-bold ${isActive ? 'bg-cream text-brand' : 'text-cream hover:bg-board'}`;

/** Menu del gestionale nell'intestazione verde (punto 5): un solo livello, le voci delle funzioni spente non compaiono. */
export function StaffNav() {
  const { t } = useStaffT();
  const { user } = useAuth();
  const closures = useFeature('closures');
  const disputes = useFeature('disputes');
  const priceHours = useFeature('price_hours');
  const reception = useFeature('reception');
  const on: Partial<Record<FeatureName, boolean>> = { closures, disputes, price_hours: priceHours, reception };
  // Stessa richiesta della pagina «Aperte»: il numero nel menu scende appena una richiesta viene risolta.
  const openDisputes = useDisputes('open', disputes).data?.length ?? 0;
  return (
    <nav aria-label={t('menu.label')} className="flex flex-wrap items-center gap-1">
      {(user?.role === 'admin' ? [...ITEMS, ...ADMIN_ITEMS] : ITEMS).filter((item) => item.feature === undefined || on[item.feature] === true).map((item) => (
        <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
          {t(`menu.${item.key}`)}
          {item.key === 'disputes' && openDisputes > 0 ? (
            <>
              <span aria-hidden="true" className="ml-2 rounded-full bg-busy-bg px-2 text-busy-fg">
                {openDisputes}
              </span>
              <span className="sr-only"> ({openDisputes} {t('menu.disputesOpen')})</span>
            </>
          ) : null}
        </NavLink>
      ))}
    </nav>
  );
}

/** Gestionale per PC: il menu sta nell'intestazione (StaffNav), qui solo la schermata scelta. */
export function StaffLayout() {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <Outlet />
    </section>
  );
}
