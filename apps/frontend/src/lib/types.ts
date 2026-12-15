/** Forme delle risposte dell'API usate dalla bacheca e dall'area cliente. */

/** Una parte occupata di un campo: prenotata o chiusa, mai chi. */
export interface BoardInterval {
  startsAt: string;
  endsAt: string;
  status: 'booked' | 'closed';
}

/** M1: un giorno di un campo, con le parti occupate e gli inizi liberi (ogni 15 minuti, durata standard). */
export interface BoardDay {
  date: string;
  busy: BoardInterval[];
  starts: string[];
}

export interface BoardCourt {
  courtId: string;
  name: string;
  sport: string;
  slotMinutes: number;
  priceCents: number;
  days: BoardDay[];
}

export interface AvailabilityResponse {
  /** L'ora del server: decide cosa è passato e dove sta la linea di «adesso». */
  now: string;
  courts: BoardCourt[];
}

export interface PublicInfo {
  hours: { open: string; close: string };
  rules: { cancellationWindowMinutes: number; bookingHorizonDays: number; maxActiveBookings: number };
  /** `null` quando la funzione «informazioni della struttura» è spenta. */
  facilityInfo: Record<string, unknown> | null;
  courts: Array<{ courtId: string; name: string; sport: string; slotMinutes: number; active: boolean; priceCents: number }>;
}

export type CancellationKind = 'free' | 'late' | 'not_allowed';

export interface CustomerBooking {
  id: string;
  courtId: string;
  courtName: string;
  kind: 'standard' | 'special';
  startsAt: string;
  endsAt: string;
  state: 'active' | 'cancelled' | 'late_cancelled' | 'closure_cancelled';
  paymentState: 'due' | 'paid' | 'unpaid_strike' | 'waived' | 'none';
  priceCents: number;
  cancellation: CancellationKind;
  /** Perché è stata cancellata (es. 'strike_blocked'); null se non lo è. */
  cancelReason: string | null;
  /** Il motivo scritto dall'admin per la cancellazione straordinaria (M7); null altrimenti. */
  adminNote: string | null;
  /** Se l'admin ha spostato la prenotazione: il motivo e la posizione di prima. */
  adminMove: { reason: string; fromCourtName: string; fromStartsAt: string } | null;
}

export interface CustomerStatus {
  customerId: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  email: string | null;
  phone: string | null;
  locale: 'it' | 'en' | 'de' | 'fr';
  status: 'active' | 'deletion_pending' | 'anonymized';
  card: {
    id: string;
    number: string;
    status: 'pending' | 'active' | 'blocked' | 'replaced' | 'deactivated';
    blockReason: 'lost' | 'other' | null;
    /** Date locali `yyyy-MM-dd`: la tessera vale dal primo al secondo giorno compresi. */
    validFrom: string | null;
    validUntil: string | null;
    expired: boolean;
    expiresSoon: boolean;
  } | null;
  activeStrikes: Array<{ id: string; kind: 'automatic' | 'manual'; reason: string | null; bookingId: string | null; createdAt: string }>;
  eligibility: { eligible: true } | { eligible: false; reason: 'ACCOUNT_NOT_ACTIVE' | 'CARD_NOT_ACTIVE' | 'CARD_EXPIRED' | 'STRIKE_BLOCKED' };
  openDebt: { fineCents: number; lateCancellationCents: number; totalCents: number; bookingIds: string[] };
  /** Avviso dell'admin sul debito: presente solo finché c'è qualcosa da pagare. */
  paymentReminder: {
    remindedAt: string;
    totalCents: number;
    bookings: Array<{ id: string; courtName: string; startsAt: string; priceCents: number }>;
  } | null;
  /** Solo con status deletion_pending: l'importo da saldare perché la cancellazione avvenga (include le prenotazioni già iniziate e non pagate). */
  deletionDebtCents: number | null;
}
