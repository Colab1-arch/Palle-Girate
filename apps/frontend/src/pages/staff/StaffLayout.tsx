import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { useDisputes } from '../../lib/staffQueries';
import { useStaffT } from '../../lib/useStaffT';

const ITEMS = [
  { to: '/gestionale', key: 'agenda', end: true },
  { to: '/gestionale/cerca', key: 'search', end: false },
  { to: '/gestionale/nuovo-cliente', key: 'newCustomer', end: false },
  { to: '/gestionale/chiudi-campo', key: 'closure', end: false },
  { to: '/gestionale/non-pagate', key: 'unpaid', end: false },
  { to: '/gestionale/rimborsi', key: 'refunds', end: false },
  { to: '/gestionale/richieste', key: 'disputes', end: false },
] as const;

/** Voci riservate all'admin (il server controlla comunque ogni richiesta). */
const ADMIN_ITEMS = [
  { to: '/gestionale/prezzi', key: 'prices', end: false },
  { to: '/gestionale/orari', key: 'hours', end: false },
  { to: '/gestionale/account', key: 'accounts', end: false },
] as const;

// Voci a pillola: quella attiva è piena (e ha aria-current="page"), le altre si tingono di salvia al passaggio.
const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-full px-4 text-lg font-semibold transition-colors duration-150 ease-soft ${isActive ? 'bg-brand text-cream' : 'hover:bg-sage/20'}`;

/** Gestionale per PC e tablet: menu laterale piatto (un solo livello) e, a destra, la schermata scelta. */
export function StaffLayout() {
  const { t } = useStaffT();
  const { user } = useAuth();
  // Stessa richiesta della pagina «Aperte»: il numero nel menu scende appena una richiesta viene risolta.
  const openDisputes = useDisputes('open').data?.length ?? 0;
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      {/* L'intestazione dell'app resta fissa in alto: il menu si ferma sotto di lei. */}
      <aside className="flex flex-col gap-2 md:sticky md:top-24 md:w-56 md:shrink-0 print:hidden">
        <h1 className="text-3xl font-bold tracking-tight">{t('title')}</h1>
        {user && user.role !== 'customer' ? <p>{t(`role.${user.role}`)}</p> : null}
        <nav aria-label={t('menu.label')} className="flex flex-row flex-wrap gap-1 md:flex-col">
          {(user?.role === 'admin' ? [...ITEMS, ...ADMIN_ITEMS] : ITEMS).map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={linkClass}>
              {t(`menu.${item.key}`)}
              {item.key === 'disputes' && openDisputes > 0 ? (
                <>
                  <span aria-hidden="true" className="ml-2 rounded-full bg-busy-bg px-2.5 text-busy-fg">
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
