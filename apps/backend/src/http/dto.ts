import type { Booking } from '../modules/bookings/repository.js';

export interface BookingDto {
  id: string;
  courtId: string;
  customerId: string | null;
  label: string | null;
  kind: Booking['kind'];
  seriesId: string | null;
  startsAt: string;
  endsAt: string;
  originalEndsAt: string | null;
  state: Booking['state'];
  paymentState: Booking['payment_state'];
  priceCents: number;
  priceNote: string | null;
}

export function bookingDto(b: Booking): BookingDto {
  return {
    id: b.id,
    courtId: b.court_id,
    customerId: b.customer_id,
    label: b.label,
    kind: b.kind,
    seriesId: b.series_id,
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    originalEndsAt: b.original_ends_at?.toISOString() ?? null,
    state: b.state,
    paymentState: b.payment_state,
    priceCents: b.price_cents,
    priceNote: b.price_note,
  };
}
