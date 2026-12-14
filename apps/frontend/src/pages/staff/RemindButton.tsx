import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { api } from '../../lib/api';
import { romeDate } from '../../lib/format';
import { useRefreshStaff } from '../../lib/staffQueries';
import { useFormatters } from '../../lib/useFormatters';
import { useStaffT } from '../../lib/useStaffT';

/** «Avvisa» (solo admin): il cliente vede l'avviso nella sua area; sotto, la data dell'ultimo avviso. */
export function RemindButton({ customerId, remindedAt, label }: { customerId: string; remindedAt: string | null; label?: string }) {
  const { t, errorText } = useStaffT();
  const format = useFormatters();
  const refresh = useRefreshStaff();
  const [sentAt, setSentAt] = useState<string | null>(null);
  const send = useMutation({
    mutationFn: () => api.post<{ remindedAt: string }>(`/api/staff/customers/${customerId}/payment-reminder`),
    onSuccess: (result) => {
      setSentAt(result.remindedAt);
      void refresh();
    },
  });
  const last = sentAt ?? remindedAt;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button variant="secondary" aria-label={label} disabled={send.isPending} onClick={() => { send.mutate(); }}>
        {send.isPending ? t('common.wait') : t('remind.button')}
      </Button>
      {last ? <p className="text-sm">{t('remind.done', { date: format.shortDate(romeDate(last)), time: format.time(last) })}</p> : null}
      {send.error ? <Alert>{errorText(send.error)}</Alert> : null}
    </div>
  );
}
