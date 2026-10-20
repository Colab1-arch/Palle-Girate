import type { ButtonHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary';

const base =
  'inline-flex min-h-11 items-center justify-center rounded-xl px-5 py-2 text-base font-semibold transition duration-150 ease-soft active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:active:scale-100';
const variants: Record<Variant, string> = {
  primary: 'bg-brand text-cream shadow-card hover:bg-brand/90',
  secondary: 'bg-surface text-brand ring-1 ring-line/20 hover:bg-sage/20',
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
