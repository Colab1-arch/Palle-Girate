import type { OpeningHours, StaffDisputeDto } from '@palle/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { keys, LIVE_DATA, useAvailability, usePublicInfo } from './queries';
import type { AdminSettings, AgendaEntry, BookingDetail, CustomerSearchHit, RefundDue, StaffAccount, StaffCustomer, UnpaidEntry } from './staffTypes';
import type { BoardCourt } from './types';

export type DisputeScope = 'open' | 'all';

export const staffKeys = {
  agenda: (date: string) => ['staff', 'agenda', date] as const,
  unpaid: ['staff', 'unpaid'] as const,
  refunds: ['staff', 'refunds'] as const,
  disputes: (scope: DisputeScope) => ['staff', 'disputes', scope] as const,
  customer: (id: string) => ['staff', 'customer', id] as const,
  search: (q: string) => ['staff', 'search', q] as const,
  booking: (id: string) => ['staff', 'booking', id] as const,
  settings: ['staff', 'admin', 'settings'] as const,
  accounts: ['staff', 'admin', 'accounts'] as const,
};

export function useAgenda(date: string) {
  return useQuery({ queryKey: staffKeys.agenda(date), queryFn: () => api.get<AgendaEntry[]>(`/api/staff/agenda?date=${date}`), ...LIVE_DATA });
}

export function useUnpaid() {
  return useQuery({ queryKey: staffKeys.unpaid, queryFn: () => api.get<UnpaidEntry[]>('/api/staff/unpaid'), ...LIVE_DATA });
}

export function useRefunds() {
  return useQuery({ queryKey: staffKeys.refunds, queryFn: () => api.get<RefundDue[]>('/api/staff/refunds') });
}

/** Richieste dei clienti: le aperte (le più vecchie prima) o tutte. Si ricaricano come l'agenda. */
export function useDisputes(scope: DisputeScope, enabled = true) {
  return useQuery({ queryKey: staffKeys.disputes(scope), queryFn: () => api.get<StaffDisputeDto[]>(`/api/staff/disputes?status=${scope}`), enabled, ...LIVE_DATA });
}

export function useStaffCustomer(id: string, enabled = true) {
  return useQuery({ queryKey: staffKeys.customer(id), queryFn: () => api.get<StaffCustomer>(`/api/staff/customers/${id}`), enabled });
}

/** `q` vuoto = nessuna ricerca. */
export function useCustomerSearch(q: string) {
  return useQuery({
    queryKey: staffKeys.search(q),
    queryFn: () => api.get<CustomerSearchHit[]>(`/api/staff/customers?q=${encodeURIComponent(q)}`),
    enabled: q !== '',
  });
}

export function useBookingDetail(id: string) {
  return useQuery({ queryKey: staffKeys.booking(id), queryFn: () => api.get<BookingDetail>(`/api/staff/bookings/${id}`) });
}

export function useAdminSettings() {
  return useQuery({ queryKey: staffKeys.settings, queryFn: () => api.get<AdminSettings>('/api/admin/settings') });
}

export function useStaffAccounts() {
  return useQuery({ queryKey: staffKeys.accounts, queryFn: () => api.get<StaffAccount[]>('/api/admin/staff') });
}

export type ActiveCourts = { status: 'pending' } | { status: 'error'; error: unknown } | { status: 'success'; courts: BoardCourt[]; hours: OpeningHours };

/** I campi della bacheca senza quelli non attivi (la bacheca li mostra tutti «chiusi»; l'attivo si legge dalle informazioni pubbliche). */
export function useActiveCourts(): ActiveCourts {
  const availability = useAvailability();
  const info = usePublicInfo();
  if (availability.isError) return { status: 'error', error: availability.error };
  if (info.isError) return { status: 'error', error: info.error };
  if (!availability.isSuccess || !info.isSuccess) return { status: 'pending' };
  const active = new Set(info.data.courts.filter((c) => c.active).map((c) => c.courtId));
  return { status: 'success', courts: availability.data.courts.filter((c) => active.has(c.courtId)), hours: info.data.hours };
}

/** Dopo ogni azione del gestionale si ricaricano agenda, elenchi e schede, la bacheca e le informazioni pubbliche (prezzi, orari). */
export function useRefreshStaff() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['staff'] }),
      queryClient.invalidateQueries({ queryKey: keys.availability }),
      queryClient.invalidateQueries({ queryKey: keys.info }),
    ]);
}
