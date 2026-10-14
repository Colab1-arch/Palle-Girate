import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useRefreshStaff } from '../lib/staffQueries';
import { useStaffT } from '../lib/useStaffT';
import { Alert } from './Alert';
import { Button } from './Button';
import { Modal } from './Modal';

interface ConfirmDialogProps<R> {
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  /** L'azione da eseguire solo dopo la conferma esplicita (D21). */
  run: () => Promise<R>;
  onDone: (result: R) => void;
  onClose: () => void;
  /** Impedisce la conferma finché i dati richiesti non sono completi. */
  disabled?: boolean;
}

/** Conferma esplicita prima di un'azione che costa, annulla o chiude: «Sì, …» in evidenza, «No, …» accanto. */
export function ConfirmDialog<R>({ title, children, confirmLabel, cancelLabel, run, onDone, onClose, disabled = false }: ConfirmDialogProps<R>) {
  const { t, errorText } = useStaffT();
  const refresh = useRefreshStaff();
  const action = useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      void refresh();
      onDone(result);
    },
  });
  return (
    <Modal title={title} onClose={onClose}>
      {children}
      {action.error ? <Alert>{errorText(action.error)}</Alert> : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button disabled={action.isPending || disabled} onClick={() => { action.mutate(); }}>
          {action.isPending ? t('common.wait') : confirmLabel}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {cancelLabel}
        </Button>
      </div>
    </Modal>
  );
}
