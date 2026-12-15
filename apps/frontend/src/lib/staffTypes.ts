/** Forme delle risposte dell'API del gestionale. */
import type { CustomerBooking, CustomerStatus } from './types';

export type BookingKind = 'standard' | 'special';
export type BookingState = 'active' | 'cancelled' | 'late_cancelled' | 'closure_cancelled';
export type PaymentState = 'due' | 'paid' | 'unpaid_strike' | 'waived' | 'none';

export interface AgendaEntry {
  bookingId: string;
  courtId: string;
  courtName: string;
  kind: BookingKind;
  startsAt: string;
  endsAt: string;
  /** Fine prevista prima di «Libera il campo» (M5), se il campo è stato liberato. */
  originalEndsAt?: string | null;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  cardNumber: string | null;
  label: string | null;
}

export interface UnpaidEntry {
  bookingId: string;
  courtName: string;
  startsAt: string;
  state: BookingState;
  paymentState: PaymentState;
  priceCents: number;
  customerId: string | null;
  customerName: string | null;
  label: string | null;
  remindedAt: string | null;
}

export interface RefundDue {
  bookingId: string;
  customerId: string | null;
  priceCents: number;
  startsAt: string;
  /** 'closure' per la chiusura di un campo, 'admin_cancelled' per la cancellazione straordinaria dell'ASD, 'account_deleted' se il cliente ha cancellato l'account. */
  cancelReason: string | null;
}

export interface BookingDetail {
  booking: {
    id: string;
    courtId: string;
    customerId: string | null;
    label: string | null;
    kind: BookingKind;
    startsAt: string;
    endsAt: string;
    state: BookingState;
    paymentState: PaymentState;
    priceCents: number;
    priceNote: string | null;
    /** Perché è stata cancellata (es. 'strike_blocked'); null se non lo è. */
    cancelReason: string | null;
    /** Il motivo scritto dall'admin per la cancellazione straordinaria; null altrimenti. */
    cancelNote: string | null;
    /** Gli spostamenti straordinari fatti dall'admin, dal più vecchio. */
    moves: Array<{ fromCourtName: string; fromStartsAt: string; toCourtName: string; toStartsAt: string; reason: string; movedAt: string }>;
    /** I cambi di prezzo dell'admin (prenotazioni con etichetta), dal più vecchio. */
    priceChanges: Array<{ oldPriceCents: number; newPriceCents: number; note: string; changedAt: string }>;
  };
  payments: Array<{
    id: string;
    kind: 'payment' | 'refund';
    amountCents: number;
    receivedAt: string;
    note: string | null;
    voidedAt: string | null;
    voidReason: string | null;
  }>;
}

export interface CustomerSearchHit {
  customerId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  cardNumber: string | null;
  cardStatus: 'pending' | 'active' | 'blocked' | 'replaced' | 'deactivated' | null;
  status: 'active' | 'deletion_pending' | 'anonymized';
}

/** Scheda del cliente: lo stato visto dal cliente più le prenotazioni. */
export interface StaffCustomer extends CustomerStatus {
  upcomingBookings: CustomerBooking[];
  pastBookings: CustomerBooking[];
}

/** Si può incassare una prenotazione attiva o cancellata in ritardo ancora dovuta, o una multa; a 0 € non c'è nulla da incassare. */
export function isPayable(b: { state: BookingState; paymentState: PaymentState; priceCents: number }): boolean {
  return b.priceCents > 0 && (b.state === 'active' || b.state === 'late_cancelled') && (b.paymentState === 'due' || b.paymentState === 'unpaid_strike');
}

/**
 * Debito aperto del cliente (come `getOpenDebt` del server): multe non pagate e cancellazioni tardive ancora dovute.
 * Una fascia finita ma ancora da elaborare dal job di fine fascia non lo è ancora.
 */
export function isOpenDebt(b: { state: BookingState; paymentState: PaymentState }): boolean {
  return b.paymentState === 'unpaid_strike' || (b.state === 'late_cancelled' && b.paymentState === 'due');
}

/** L'admin può condonare una multa non pagata o una cancellazione tardiva ancora dovuta. */
export function isWaivable(b: { state: BookingState; paymentState: PaymentState }): boolean {
  return b.paymentState === 'unpaid_strike' || (b.state === 'late_cancelled' && b.paymentState === 'due');
}

/** Account della reception (elenco dell'admin). */
export interface StaffAccount {
  id: string;
  login: string;
  status: 'active' | 'disabled';
  mustChangePassword: boolean;
  createdAt: string;
}

export interface AdminSettings {
  hours: { open: string; close: string };
}

export interface SettingsSaved {
  settings: AdminSettings;
  bookingsOutsideHours: string[];
}

export function customerLabel(c: { firstName: string; lastName: string }): string {
  return `${c.firstName} ${c.lastName}`;
}
