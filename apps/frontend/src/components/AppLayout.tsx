import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { isStaff } from '../auth/types';
import { useFeature } from '../features/FeaturesContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { errorMessage } from '../lib/errors';
import { Alert } from './Alert';
import { Button } from './Button';
import { LanguageSelect } from './LanguageSelect';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-lg px-3 font-semibold text-brand underline-offset-4 hover:underline ${isActive ? 'underline' : ''}`;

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
  const registration = useFeature('registration');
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

  return (
    <div className="min-h-screen bg-cream text-brand print:bg-white">
      <header className="border-b-2 border-sage bg-cream print:hidden">
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3`}>
          <NavLink to="/" className="inline-flex min-h-11 items-center text-2xl font-bold">
            {t('brand')}
          </NavLink>
          <nav aria-label={t('nav.main')} className="flex flex-wrap items-center gap-1">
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
            {user ? null : (
              <>
                <NavLink to="/accedi" className={linkClass}>
                  {t('nav.login')}
                </NavLink>
                {registration ? (
                  <NavLink to="/registrati" className={linkClass}>
                    {t('nav.register')}
                  </NavLink>
                ) : null}
              </>
            )}
            {user ? (
              <Button variant="secondary" onClick={() => void handleLogout()}>
                {t('nav.logout')}
              </Button>
            ) : null}
          </nav>
          {staff ? null : <LanguageSelect />}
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
      <footer className={`mx-auto ${width} px-4 pb-6 print:hidden`}>
        <NavLink to="/privacy" className={linkClass}>
          {t('privacy.link')}
        </NavLink>
      </footer>
    </div>
  );
}
