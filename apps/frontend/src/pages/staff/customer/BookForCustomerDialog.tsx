import { useMutation } from '@tanstack/react-query';
import { api } from '../../../lib/api';
import { useStaffT } from '../../../lib/useStaffT';
import { MoveWindow, type MoveChoice } from '../../board/MoveWindow';

/** Prenotazione fatta al gabbiotto per un cliente: gli stessi passi di «Prenota», in una finestra. */
export function BookForCustomerDialog({ customerId, customerName, onClose, onBooked }: {
  customerId: string;
  customerName: string;
  onClose: () => void;
  onBooked: (choice: MoveChoice) => void;
}) {
  const { t, errorText } = useStaffT();
  const book = useMutation({
    mutationFn: ({ court, slot }: MoveChoice) =>
      api.post('/api/staff/bookings', { courtId: court.courtId, startsAt: new Date(slot.startsAt).toISOString(), customerId }),
    onSuccess: (_data, choice) => { onBooked(choice); },
  });
  return (
    <MoveWindow
      title={t('book.title', { name: customerName })}
      confirmLabel={t('book.confirm')}
      pending={book.isPending}
      error={book.error ? errorText(book.error) : null}
      onChange={() => { book.reset(); }}
      onConfirm={(choice) => { book.mutate(choice); }}
      onClose={onClose}
    />
  );
}
