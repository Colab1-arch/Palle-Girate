import type { Kysely } from 'kysely';
import type { Database } from '../db/database.js';

export const TEMPLATES = {
  bookingConfirmed: 'booking.confirmed',
  bookingRescheduled: 'booking.rescheduled',
  bookingCancelled: 'booking.cancelled',
  bookingLateCancelled: 'booking.late_cancelled',
  bookingClosureCancelled: 'booking.closure_cancelled',
  bookingCancelledByAdmin: 'booking.cancelled_by_admin',
  bookingMovedByAdmin: 'booking.moved_by_admin',
  bookingsCancelledOnBlock: 'bookings.cancelled_on_block',
  strikeAssigned: 'strike.assigned',
  strikeBlocked: 'strike.blocked',
  staffBookingCreated: 'staff.booking_created',
  staffBookingRescheduled: 'staff.booking_rescheduled',
  staffBookingCancelled: 'staff.booking_cancelled',
  staffBookingUnpaid: 'staff.booking_unpaid',
  staffSpecialUnpaid: 'staff.special_unpaid',
  staffStrike: 'staff.strike',
  staffClosure: 'staff.closure',
  staffAdminEmergencyReset: 'staff.admin_emergency_reset',
  staffDisputeOpened: 'staff.dispute_opened',
  disputeResolved: 'dispute.resolved',
  accountDeletionPending: 'account.deletion_pending',
  accountDeleted: 'account.deleted',
} as const;

export type TemplateName = (typeof TEMPLATES)[keyof typeof TEMPLATES];

/** Solo ID e valori non personali: il testo viene composto al momento dell'invio (piano 3). */
export type OutboxParams = Record<string, string | number | boolean | null>;

export interface OutboxMessage {
  channel: 'customer' | 'staff';
  userId?: string | null;
  template: TemplateName;
  params: OutboxParams;
  dedupeKey?: string;
  scheduledFor: Date;
}

export async function enqueueNotification(db: Kysely<Database>, msg: OutboxMessage): Promise<void> {
  const insert = db.insertInto('notification_outbox').values({
    channel: msg.channel,
    user_id: msg.userId ?? null,
    template: msg.template,
    params: JSON.stringify(msg.params),
    dedupe_key: msg.dedupeKey ?? null,
    scheduled_for: msg.scheduledFor,
  });
  if (msg.dedupeKey) {
    await insert.onConflict((oc) => oc.column('dedupe_key').doNothing()).execute();
  } else {
    await insert.execute();
  }
}
