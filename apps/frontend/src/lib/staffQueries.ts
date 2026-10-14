import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { keys } from './queries';
import type { AgendaEntry, BookingDetail, CustomerSearchHit, RefundDue, StaffCustomer, UnpaidEntry } from './staffTypes';

export const staffKeys = {
  agenda: (date: string) => ['staff', 'agenda', date] as const,
  unpaid: ['staff', 'unpaid'] as const,
  refunds: ['staff', 'refunds'] as const,
  customer: (id: string) => ['staff', 'customer', id] as const,
  search: (q: string) => ['staff', 'search', q] as const,
  booking: (id: string) => ['staff', 'booking', id] as const,
};

export function useAgenda(date: string) {
  return useQuery({ queryKey: staffKeys.agenda(date), queryFn: () => api.get<AgendaEntry[]>(`/api/staff/agenda?date=${date}`) });
}

export function useUnpaid() {
  return useQuery({ queryKey: staffKeys.unpaid, queryFn: () => api.get<UnpaidEntry[]>('/api/staff/unpaid') });
}

export function useRefunds() {
  return useQuery({ queryKey: staffKeys.refunds, queryFn: () => api.get<RefundDue[]>('/api/staff/refunds') });
}

export function useStaffCustomer(id: string) {
  return useQuery({ queryKey: staffKeys.customer(id), queryFn: () => api.get<StaffCustomer>(`/api/staff/customers/${id}`) });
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

/** Dopo ogni azione della reception si ricaricano agenda, elenchi e schede, e la bacheca. */
export function useRefreshStaff() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['staff'] }),
      queryClient.invalidateQueries({ queryKey: keys.availability }),
    ]);
}
