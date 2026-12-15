import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export type ModalSize = 'md' | 'lg' | 'wide' | 'xl';

interface ModalProps {
  title: string;
  /** Riga accanto al titolo (per esempio il nome del cliente). */
  subtitle?: string;
  /** Finestra larga, per tabelle e griglie. */
  wide?: boolean;
  /** `lg`: conferme con la prenotazione in alto (cancellazioni); `xl`: molto larga, si vede tutta (spostamento). */
  size?: ModalSize;
  /**
   * Con `false` la finestra si chiude solo con un suo pulsante: niente X, niente clic sullo sfondo, niente Esc (per ciò
   * che si vede una volta sola, come la password temporanea).
   */
  dismissible?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
const WIDTHS: Record<ModalSize, string> = { md: 'max-w-lg', lg: 'max-w-2xl', wide: 'max-w-4xl', xl: 'max-w-6xl' };

/**
 * Finestra (punto 2 dell'interfaccia): si vede tutta, si chiude con la X, con un clic sullo sfondo e con Esc, tranne
 * quando è bloccata. Il focus entra nella finestra, Tab resta dentro e il focus torna dove era.
 */
export function Modal({ title, subtitle, wide = false, size, dismissible = true, onClose, children }: ModalProps) {
  const { t } = useTranslation('public');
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

  // Solo un clic sullo sfondo stesso chiude: un trascinamento nato dentro la finestra non deve chiuderla.
  function handleBackdrop(event: MouseEvent<HTMLDivElement>) {
    if (dismissible && event.target === event.currentTarget) onClose();
  }

  const width = WIDTHS[size ?? (wide ? 'wide' : 'md')];
  return (
    <div
      data-testid="modal-backdrop"
      onMouseDown={handleBackdrop}
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-brand/60 p-4 sm:items-center"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className={`flex w-full ${width} flex-col gap-4 rounded-[18px] bg-cream p-5 shadow-[0_24px_60px_rgba(0,0,0,.45)] sm:px-7 sm:py-6`}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="display text-3xl">
            {title}
            {subtitle ? <span className="ml-2 align-middle font-sans text-lg font-bold normal-case text-moss">· {subtitle}</span> : null}
          </h2>
          {dismissible ? (
            <button
              type="button"
              aria-label={t('dialog.close')}
              onClick={onClose}
              className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border-2 border-brand text-3xl leading-none hover:bg-paper"
            >
              <span aria-hidden="true">×</span>
            </button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}
