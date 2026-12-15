import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthContext';
import { isStaff } from '../auth/types';
import { useFeature } from '../features/FeaturesContext';
import { useAreaTranslation } from '../auth/useAreaTranslation';
import { errorMessage } from '../lib/errors';
import { Alert } from './Alert';
import { LanguageSelect } from './LanguageSelect';
import { StaffNav } from '../pages/staff/StaffLayout';

// Intestazione verde (punto 5): la voce attiva è crema con il testo verde.
const linkClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex min-h-11 items-center rounded-[10px] px-4 font-bold ${isActive ? 'bg-cream text-brand' : 'text-cream hover:bg-board'}`;
const footerLink = 'inline-flex min-h-11 items-center font-bold underline underline-offset-4';

/** Il marchio: tre palle (crema, salvia, verde) come nel logo, e il nome in Saira. */
function Brand({ sub }: { sub?: string | undefined }) {
  return (
    <span className="inline-flex items-center gap-3">
      <span aria-hidden="true" className="relative inline-block h-[34px] w-[38px]">
        <i className="absolute left-[9px] top-0 size-[19px] rounded-full border-[3px] border-cream bg-cream" />
        <i className="absolute left-0 top-[14px] size-[19px] rounded-full border-[3px] border-cream bg-sage" />
        <i className="absolute left-[19px] top-[14px] size-[19px] rounded-full border-[3px] border-cream bg-brand" />
      </span>
      <span className="display text-3xl">{'Palle Girate'}</span>
      {sub ? <span className="text-base font-bold opacity-75">{sub}</span> : null}
    </span>
  );
}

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
  // Le bozze sono per il PC a 1440 px: la pagina usa fino a 1440 px meno i margini.
  const width = 'max-w-[1440px]';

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

  const inStaff = staff && pathname.startsWith('/gestionale');
  return (
    <div className="min-h-screen bg-cream text-brand print:bg-white">
      <header className="bg-brand text-cream print:hidden">
        <div className={`mx-auto flex ${width} flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-10`}>
          <NavLink to={staff ? '/gestionale' : '/'} className="inline-flex min-h-11 items-center" aria-label={t('brand')}>
            <Brand sub={staff ? t('nav.staffArea') : undefined} />
          </NavLink>
          <div className="flex flex-1 flex-wrap items-center gap-1">
            {staff ? (
              <StaffNav />
            ) : (
              <nav aria-label={t('nav.main')} className="flex flex-wrap items-center gap-1">
                <NavLink to="/" end className={linkClass}>
                  {t('nav.board')}
                </NavLink>
                {user?.role === 'customer' ? (
                  <>
                    <NavLink to="/prenota" className={linkClass}>
                      {t('nav.book')}
                    </NavLink>
                    <NavLink to="/area" className={linkClass}>
                      {t('nav.myArea')}
                    </NavLink>
                    <NavLink to="/profilo" className={linkClass}>
                      {t('nav.profile')}
                    </NavLink>
                  </>
                ) : null}
              </nav>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {staff ? null : <LanguageSelect />}
            {user ? null : (
              <>
                <NavLink to="/accedi" className={({ isActive }) => `inline-flex min-h-11 items-center rounded-[10px] border-2 border-cream px-4 font-bold ${isActive ? 'bg-cream text-brand' : 'hover:bg-board'}`}>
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
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-11 items-center rounded-[10px] border-2 border-cream px-4 font-bold hover:bg-board"
              >
                {t('nav.logout')}
              </button>
            ) : null}
          </div>
        </div>
        {logoutError ? (
          <div className={`mx-auto ${width} px-4 pb-3 sm:px-10`}>
            <Alert>{logoutError}</Alert>
          </div>
        ) : null}
      </header>
      <main className={`mx-auto ${width} px-4 py-6 sm:px-10 print:p-0`}>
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
      {inStaff ? null : (
        <footer className={`mx-auto ${width} px-4 pb-6 sm:px-10 print:hidden`}>
          <NavLink to="/privacy" className={footerLink}>
            {t('privacy.link')}
          </NavLink>
        </footer>
      )}
    </div>
  );
}
