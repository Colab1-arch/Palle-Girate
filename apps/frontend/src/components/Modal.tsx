import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

interface ModalProps {
  title: string;
  /** Finestra larga, per tabelle e griglie. */
  wide?: boolean;
  /** Con `false` Esc non chiude la finestra: si esce solo con un pulsante (per ciò che si vede una volta sola). */
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

/** Finestra di conferma: il focus entra nella finestra, Esc la chiude (se non è bloccata), Tab resta dentro e il focus torna dove era. */
export function Modal({ title, wide = false, dismissible = true, onClose, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      previous?.focus();
    };
  }, []);

  // Anche quando la finestra cambia passo (nuovo titolo) il focus torna sulla finestra: il pulsante premuto è sparito.
  useEffect(() => {
    dialogRef.current?.focus();
  }, [title]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (dismissible) onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Sul telefono la finestra sale dal basso; da `sm` in su compare al centro. Si posiziona con i margini automatici e non
  // con items-end/items-center: una finestra più alta dello schermo strariperebbe verso l'alto, dove non si scorre,
  // e titolo e prime righe resterebbero irraggiungibili. I margini automatici invece si azzerano e si parte dall'alto.
  return (
    <div className="fixed inset-0 z-50 flex justify-center overflow-y-auto bg-brand/50 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`mt-auto flex h-fit w-full sm:mb-auto ${wide ? 'max-w-4xl' : 'max-w-lg'} animate-sheet flex-col gap-4 rounded-2xl bg-surface p-5 shadow-lift sm:animate-pop sm:p-6`}
      >
        <h2 id={titleId} className="text-2xl font-bold tracking-tight">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
