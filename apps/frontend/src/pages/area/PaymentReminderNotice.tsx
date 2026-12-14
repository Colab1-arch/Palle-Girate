import { useAreaTranslation } from '../../auth/useAreaTranslation';
import { useCustomerStatus } from '../../lib/queries';
import { useFormatters } from '../../lib/useFormatters';

/** Avviso di pagamento dell'admin, in cima all'area del cliente qualunque sezione sia aperta. */
export function PaymentReminderNotice() {
  const { t } = useAreaTranslation();
  const format = useFormatters();
  const reminder = useCustomerStatus().data?.paymentReminder;
  if (!reminder) return null;
  return (
    <section role="status" className="flex flex-col gap-2 rounded-xl border-2 border-brand bg-free-bg p-4 text-free-fg">
      <p className="text-lg font-bold">{t('status.reminder.title', { amount: format.price(reminder.totalCents) })}</p>
      <ul className="list-disc pl-6">
        {reminder.bookings.map((b) => (
          <li key={b.id}>
            {t('status.reminder.booking', { court: b.courtName, day: format.dayOfInstant(b.startsAt), time: format.time(b.startsAt) })}
          </li>
        ))}
      </ul>
      <p className="font-bold">{t('status.reminder.warning')}</p>
    </section>
  );
}
