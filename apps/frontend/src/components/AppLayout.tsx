import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { isStaff } from '../auth/types';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { errorMessage } from '../lib/errors';
import { Alert } from './Alert';
import { LanguageSelect } from './LanguageSelect';

const pill = 'inline-flex min-h-11 items-center rounded-full px-4 font-semibold transition duration-150 ease-soft';

// La voce attiva è una pillola tenue; per i lettori di schermo NavLink aggiunge aria-current="page".
const linkClass = ({ isActive }: { isActive: boolean }) => `${pill} text-brand ${isActive ? 'bg-sage/25' : 'hover:bg-sage/15'}`;

/** Da ospite si entra da una sola voce, piena: la registrazione si raggiunge dalla pagina di accesso. */
const loginClass = `${pill} bg-brand text-cream shadow-card hover:bg-brand/90 active:scale-[0.98]`;

const logoutClass = `${pill} bg-surface text-brand ring-1 ring-line/20 hover:bg-sage/20 active:scale-[0.98]`;

/** Intestazione e contenuto di ogni pagina. La lingua si sceglie solo fuori dal gestionale (D23). */
export function AppLayout() {
  const { user, logout, endSession } = useAuth();
  const { t } = useAreaTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { pathname } = location;
  const state: unknown = location.state;
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const staff = isStaff(user);
  // Dopo un cambio password la pagina d'arrivo lo conferma (`state` lo passa la pagina del cambio).
  const passwordChanged = typeof state === 'object' && state !== null && 'passwordChanged' in state && state.passwordChanged === true;
  // Il gestionale è per PC e tablet: usa tutta la larghezza.
  // Dopo la cancellazione dell'account l'avviso arriva dallo stato della navigazione, che poi si toglie: ricaricando la pagina non ricompare.
  const accountDeleted = typeof state === 'object' && state !== null && 'accountDeleted' in state && state.accountDeleted === true;
  const [deletedNoticePath, setDeletedNoticePath] = useState<string | null>(null);
  if (accountDeleted && deletedNoticePath !== pathname) setDeletedNoticePath(pathname);
  else if (!accountDeleted && deletedNoticePath !== null && deletedNoticePath !== pathname) setDeletedNoticePath(null);
  const search = location.search;
  useEffect(() => {
    if (!accountDeleted) return;
    // Il server ha già chiuso la sessione: la bacheca è sullo schermo, ora l'utente diventa anonimo.
    endSession();
    void navigate({ pathname, search }, { replace: true, state: null });
  }, [accountDeleted, endSession, navigate, pathname, search]);
  const width = staff && pathname.startsWith('/gestionale') ? 'max-w-7xl' : 'max-w-5xl';

  async function handleLogout() {
    setLogoutError(null);
    // Prima la bacheca, poi la chiusura della sessione: altrimenti la guardia dell'area riservata rimanderebbe all'accesso.
    await navigate('/', { replace: true });
    try {
      await logout();
    } catch (error) {
      setLogoutError(errorMessage(t, error));
    }
  }

  // Sul telefono l'intestazione scorre con la pagina e sta in due righe: marchio e lingua sopra, il menu sotto in una
  // striscia che scorre di lato. Da `sm` in su resta fissa in alto, su una riga sola finché c'è spazio.
  return (
    <div className="min-h-screen bg-canvas text-brand print:bg-white">
      <header className="z-40 border-b border-line/10 bg-surface/90 backdrop-blur sm:sticky sm:top-0 print:hidden">
        <div
          className={`mx-auto grid ${width} grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2 sm:flex sm:flex-wrap sm:justify-between sm:gap-x-6 sm:gap-y-2 sm:py-3`}
        >
          <NavLink
            to="/"
            className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded-xl text-lg font-bold tracking-tight sm:gap-3 sm:text-2xl"
          >
            {/* Marchio solo CSS: quadratino verde con un cerchio salvia. */}
            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand sm:size-8">
              <span className="size-3 rounded-full bg-sage sm:size-3.5" />
            </span>
            {t('brand')}
          </NavLink>
          <nav
            aria-label={t('nav.main')}
            className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 py-1.5 whitespace-nowrap *:shrink-0 max-sm:col-span-2 max-sm:row-start-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:p-0"
          >
            <NavLink to="/" end className={linkClass}>
              {t('nav.board')}
            </NavLink>
            {user?.role === 'customer' ? (
              <NavLink to="/area" className={linkClass}>
                {t('nav.myArea')}
              </NavLink>
            ) : null}
            {staff ? (
              <NavLink to="/gestionale" className={linkClass}>
                {t('nav.staffArea')}
              </NavLink>
            ) : null}
            {user ? (
              <button type="button" className={logoutClass} onClick={() => void handleLogout()}>
                {t('nav.logout')}
              </button>
            ) : (
              <NavLink to="/accedi" className={loginClass}>
                {t('nav.login')}
              </NavLink>
            )}
          </nav>
          {staff ? null : (
            <div className="max-sm:col-start-2 max-sm:row-start-1">
              <LanguageSelect />
            </div>
          )}
        </div>
        {logoutError ? (
          <div className="mx-auto max-w-5xl px-4 pb-3">
            <Alert>{logoutError}</Alert>
          </div>
        ) : null}
      </header>
      <main className={`mx-auto ${width} px-4 py-6 print:p-0`}>
        {passwordChanged ? (
          <div className="mb-4">
            <Alert tone="info">{t('changePassword.changed')}</Alert>
          </div>
        ) : null}
        {deletedNoticePath === pathname ? (
          <div className="mb-4">
            <Alert tone="info">{t('deleteAccount.deleted')}</Alert>
          </div>
        ) : null}
        <Outlet />
      </main>
    </div>
  );
}
