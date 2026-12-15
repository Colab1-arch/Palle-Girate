import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'gold' | 'danger';

// DESIGN.md: solidi e chiari, bordo di 2 px, angoli di 10 px, Atkinson grassetto.
const base =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border-2 px-5 py-2 text-base font-bold disabled:cursor-not-allowed disabled:opacity-50';
const variants: Record<Variant, string> = {
  primary: 'border-brand bg-brand text-cream hover:bg-board',
  secondary: 'border-brand bg-paper text-brand hover:bg-cream',
  /** Solo dentro una barra di riepilogo verde («Prenota», «Crea prenotazione»). */
  gold: 'border-gold bg-gold text-gold-ink hover:brightness-105',
  danger: 'border-busy-fg bg-white text-busy-fg hover:bg-busy-bg',
};

/** Classi di un pulsante: servono anche per i link che devono sembrare pulsanti. */
export function buttonClasses(variant: Variant = 'primary'): string {
  return `${base} ${variants[variant]}`;
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ variant = 'primary', type = 'button', className = '', ...props }: ButtonProps) {
  return <button type={type} className={`${buttonClasses(variant)} ${className}`.trim()} {...props} />;
}
