import { useState, type ReactNode } from 'react';
import { ConfirmDialog } from './ConfirmDialog';
import { TextField } from './fields';

interface ReasonConfirmDialogProps<R> {
  title: string;
  children?: ReactNode;
  /** «Motivo» o «Nota»: il testo è obbligatorio e viene inviato senza spazi ai bordi. */
  fieldLabel: string;
  missingHint: string;
  confirmLabel: string;
  cancelLabel: string;
  run: (text: string) => Promise<R>;
  onDone: (result: R) => void;
  onClose: () => void;
}

/** Conferma di un'azione dell'admin che richiede una motivazione scritta: senza testo non si può confermare. */
export function ReasonConfirmDialog<R>({ title, children, fieldLabel, missingHint, confirmLabel, cancelLabel, run, onDone, onClose }: ReasonConfirmDialogProps<R>) {
  const [text, setText] = useState('');
  const trimmed = text.trim();
  return (
    <ConfirmDialog
      title={title}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      disabled={trimmed === ''}
      run={() => run(trimmed)}
      onDone={onDone}
      onClose={onClose}
    >
      {children}
      <TextField
        label={fieldLabel}
        value={text}
        maxLength={500}
        hint={trimmed === '' ? missingHint : undefined}
        onChange={(event) => { setText(event.target.value); }}
      />
    </ConfirmDialog>
  );
}
