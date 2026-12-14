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

const ITEMS: readonly MenuItem[] = [
  { to: '/gestionale', key: 'agenda', end: true },
  { to: '/gestionale/cerca', key: 'search', end: false },
  { to: '/gestionale/nuovo-cliente', key: 'newCustomer', end: false },
  { to: '/gestionale/evento-speciale', key: 'special', end: false },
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
  `flex min-h-11 items-center rounded-lg border-2 px-3 text-lg font-semibold ${isActive ? 'border-brand bg-brand text-cream' : 'border-transparent hover:bg-sage/30'}`;

/** Gestionale per PC e tablet: menu laterale piatto (un solo livello) e, a destra, la schermata scelta. */
export function StaffLayout() {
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
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <aside className="flex flex-col gap-2 md:sticky md:top-4 md:w-56 md:shrink-0 print:hidden">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        {user && user.role !== 'customer' ? <p>{t(`role.${user.role}`)}</p> : null}
        <nav aria-label={t('menu.label')} className="flex flex-row flex-wrap gap-1 md:flex-col">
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
      </aside>
      <section className="flex min-w-0 flex-1 flex-col gap-4">
        <Outlet />
      </section>
    </div>
  );
}
