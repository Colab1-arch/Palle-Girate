import { Navigate, Outlet, useLocation } from 'react-router';
import { Loading, LoadError } from '../components/Loading';
import { useAuth } from './AuthContext';
import { homePathFor, type Role } from './types';
import { useAreaTranslation } from './useAreaTranslation';

export const LOGIN_PATH = '/accedi';
export const CHANGE_PASSWORD_PATH = '/cambia-password';

/**
 * Radice del router: aspetta di sapere chi è l'utente e, se deve cambiare la password,
 * lo porta sempre su /cambia-password (qualunque pagina stesse aprendo).
 */
export function AuthGate() {
  const { status, user, refresh } = useAuth();
  const { pathname } = useLocation();
  const { t } = useAreaTranslation();

  if (status === 'loading') return <Loading />;
  if (status === 'error') {
    return <LoadError message={t('errors.NETWORK')} retryLabel={t('common.retry')} onRetry={() => void refresh()} />;
  }
  if (user?.mustChangePassword && pathname !== CHANGE_PASSWORD_PATH) return <Navigate to={CHANGE_PASSWORD_PATH} replace />;
  return <Outlet />;
}

/** Area riservata ai ruoli indicati: gli anonimi vanno all'accesso, gli altri ruoli alla loro pagina. */
export function RequireRole({ roles }: { roles: readonly Role[] }) {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}

/** Accesso e registrazione: chi è già dentro va direttamente alla sua pagina. */
export function GuestOnly() {
  const { user } = useAuth();
  if (user) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}
