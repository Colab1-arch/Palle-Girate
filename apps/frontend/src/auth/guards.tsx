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
  if (!user) return <Navigate to={LOGIN_PATH} replace state={{ from: location.pathname + location.search }} />;
  if (!roles.includes(user.role)) return <Navigate to={homePathFor(user.role)} replace />;
  return <Outlet />;
}

/** Caratteri di controllo e barre inverse: un percorso del sito non li contiene, un indirizzo malevolo può usarli per travestirsi. */
// eslint-disable-next-line no-control-regex -- i caratteri di controllo sono proprio ciò che si vuole escludere
const UNSAFE_PATH_CHARS = /[\u0000-\u001f\u007f\\]/;

/** Percorso interno a cui tornare dopo l'accesso (`state.from`); ignora tutto ciò che non è un percorso del sito. */
export function returnPathFrom(state: unknown): string | null {
  const from: unknown = typeof state === 'object' && state !== null && 'from' in state ? state.from : null;
  if (typeof from !== 'string' || !from.startsWith('/') || from.startsWith('//') || UNSAFE_PATH_CHARS.test(from)) return null;
  // Le pagine riservate ai non registrati rimanderebbero subito qui: sarebbe un giro senza fine.
  return from.startsWith(LOGIN_PATH) || from.startsWith('/registrati') ? null : from;
}

/**
 * Accesso e registrazione: chi è già dentro va dove voleva andare (un cliente, per esempio, alla fascia scelta sulla bacheca)
 * oppure alla pagina del suo ruolo.
 */
export function GuestOnly() {
  const { user } = useAuth();
  const location = useLocation();
  if (user) {
    const target = user.role === 'customer' ? returnPathFrom(location.state) : null;
    return <Navigate to={target ?? homePathFor(user.role)} replace />;
  }
  return <Outlet />;
}
