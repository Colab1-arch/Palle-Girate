import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { LOCALES } from '@palle/shared';
import { effectiveLocale, useFeature, useFeaturesReady } from '../features/FeaturesContext';
import i18n from '../i18n';
import { ApiError, api, onUnauthorized, setCsrfToken } from '../lib/api';
import type { AuthUser } from './types';

const ME_KEY = ['auth', 'me'] as const;

interface MeResponse {
  user: AuthUser;
}

type AuthStatus = 'loading' | 'anonymous' | 'authenticated' | 'error';

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  login: (login: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /** La sessione è già finita sul server (per esempio account cancellato): l'utente diventa anonimo senza altre chiamate. */
  endSession: () => void;
  /** Rilegge l'utente da /api/auth/me (per esempio dopo il cambio password). */
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** 401 = nessuna sessione: l'utente è anonimo, non è un errore. */
async function fetchMe(): Promise<AuthUser | null> {
  try {
    return (await api.get<MeResponse>('/api/auth/me')).user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ME_KEY, queryFn: fetchMe, retry: false, staleTime: Infinity });

  // Il cliente vede il sito nella lingua del suo profilo (all'accesso e al ricaricamento); il personale resta in italiano.
  // Con le lingue in più spente il francese e il tedesco del profilo diventano inglese (effectiveLocale).
  const featuresReady = useFeaturesReady();
  const extraLanguages = useFeature('extra_languages');
  const customerLocale = me.data?.role === 'customer' && featuresReady ? effectiveLocale(me.data.locale, extraLanguages) : null;
  useEffect(() => {
    if (customerLocale !== null && LOCALES.includes(customerLocale) && i18n.resolvedLanguage !== customerLocale) {
      void i18n.changeLanguage(customerLocale);
    }
  }, [customerLocale, me.data?.id]);

  // Sessione scaduta o chiusa altrove: l'utente diventa anonimo e le guardie lo portano all'accesso.
  useEffect(
    () =>
      onUnauthorized(() => {
        if (queryClient.getQueryData(ME_KEY)) {
          queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
          queryClient.setQueryData(ME_KEY, null);
        }
      }),
    [queryClient],
  );

  const login = useCallback(
    async (loginName: string, password: string) => {
      const { user } = await api.post<MeResponse>('/api/auth/login', { login: loginName, password });
      queryClient.setQueryData(ME_KEY, user);
      return user;
    },
    [queryClient],
  );

  const endSession = useCallback(() => {
    setCsrfToken(null);
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
    queryClient.setQueryData(ME_KEY, null);
  }, [queryClient]);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } catch (error) {
      // Una sessione già scaduta (401) equivale a essere usciti.
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    endSession();
  }, [endSession]);

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ME_KEY });
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(() => {
    const user = me.data ?? null;
    let status: AuthStatus = 'loading';
    if (me.isError) status = 'error';
    else if (!me.isPending) status = user ? 'authenticated' : 'anonymous';
    return { status, user, login, logout, endSession, refresh };
  }, [me.data, me.isError, me.isPending, login, logout, endSession, refresh]);

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth va usato dentro AuthProvider');
  return value;
}
