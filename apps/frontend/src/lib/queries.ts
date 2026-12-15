import type { CustomerDisputeDto } from '@palle/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { AvailabilityResponse, CustomerBooking, CustomerStatus, PublicInfo } from './types';

/** Oggi più i 14 giorni successivi. Senza `from` il server parte dalla sua data di oggi (a Roma), così l'orologio del telefono non conta. */
export const BOARD_DAYS = 15;

/** Dati che cambiano da soli (qualcuno prenota, paga o annulla): si ricaricano ogni minuto e quando si torna sulla scheda. */
export const LIVE_DATA = { refetchInterval: 60_000, refetchOnWindowFocus: true } as const;

export const keys = {
  availability: ['public', 'availability'] as const,
  info: ['public', 'info'] as const,
  status: ['me', 'status'] as const,
  bookings: (scope: 'upcoming' | 'past') => ['me', 'bookings', scope] as const,
  disputes: ['me', 'disputes'] as const,
};

export function useAvailability() {
  return useQuery({
    queryKey: keys.availability,
    queryFn: () => api.get<AvailabilityResponse>(`/api/public/availability?days=${BOARD_DAYS}`),
    ...LIVE_DATA,
  });
}

export function usePublicInfo() {
  return useQuery({ queryKey: keys.info, queryFn: () => api.get<PublicInfo>('/api/public/info'), staleTime: 5 * 60_000 });
}

export function useCustomerStatus() {
  return useQuery({ queryKey: keys.status, queryFn: () => api.get<CustomerStatus>('/api/me/status') });
}

export function useCustomerBookings(scope: 'upcoming' | 'past', enabled = true) {
  return useQuery({ queryKey: keys.bookings(scope), queryFn: () => api.get<CustomerBooking[]>(`/api/me/bookings?scope=${scope}`), enabled });
}

export function useMyDisputes() {
  return useQuery({ queryKey: keys.disputes, queryFn: () => api.get<CustomerDisputeDto[]>('/api/me/disputes') });
}

/** Dopo una prenotazione, uno spostamento o una cancellazione cambiano la bacheca e l'area del cliente. */
export function useRefreshAfterBookingChange() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.availability }),
      queryClient.invalidateQueries({ queryKey: ['me'] }),
    ]);
}
