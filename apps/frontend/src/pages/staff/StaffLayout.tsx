import { NavLink, Outlet } from 'react-router';
import { useAuth } from '../../auth/AuthContext';
import { useDisputes } from '../../lib/staffQueries';
import { useStaffT } from '../../lib/useStaffT';

const ITEMS = [
  { to: '/gestionale', key: 'agenda', end: true },
  { to: '/gestionale/cerca', key: 'search', end: false },
  { to: '/gestionale/nuovo-cliente', key: 'newCustomer', end: false },
  { to: '/gestionale/evento-speciale', key: 'special', end: false },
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

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-11 items-center rounded-lg border-2 px-3 text-lg font-semibold ${isActive ? 'border-brand bg-brand text-cream' : 'border-transparent hover:bg-sage/30'}`;

/** Gestionale per PC e tablet: menu laterale piatto (un solo livello) e, a destra, la schermata scelta. */
export function StaffLayout() {
  const { t } = useStaffT();
  const { user } = useAuth();
  // Stessa richiesta della pagina «Aperte»: il numero nel menu scende appena una richiesta viene risolta.
  const openDisputes = useDisputes('open').data?.length ?? 0;
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start">
      <aside className="flex flex-col gap-2 md:sticky md:top-4 md:w-56 md:shrink-0 print:hidden">
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        {user && user.role !== 'customer' ? <p>{t(`role.${user.role}`)}</p> : null}
        <nav aria-label={t('menu.label')} className="flex flex-row flex-wrap gap-1 md:flex-col">
          {(user?.role === 'admin' ? [...ITEMS, ...ADMIN_ITEMS] : ITEMS).map((item) => (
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
