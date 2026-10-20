import type { Booking } from '../modules/bookings/repository.js';

export interface BookingDto {
  id: string;
  courtId: string;
  customerId: string | null;
  startsAt: string;
  endsAt: string;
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
    startsAt: b.starts_at.toISOString(),
    endsAt: b.ends_at.toISOString(),
    state: b.state,
    paymentState: b.payment_state,
    priceCents: b.price_cents,
    priceNote: b.price_note,
  };
}
