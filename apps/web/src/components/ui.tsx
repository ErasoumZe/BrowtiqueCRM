import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <p className={`font-serif text-2xl font-semibold tracking-wide ${className}`}>Browtique</p>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-4xl font-semibold text-preto">{children}</h1>
      <span className="mt-2 block h-px w-12 bg-dourado" />
    </div>
  );
}

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-preto p-4">
      <div className="w-full max-w-sm rounded-2xl bg-offwhite p-8 shadow-xl ring-1 ring-dourado/40">
        <Wordmark className="text-center text-3xl text-bordo" />
        <span className="mx-auto mt-2 block h-px w-12 bg-dourado" />
        <h1 className="mt-4 mb-6 text-center text-xl text-preto">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function Field({
  label,
  id,
  ...props
}: { label: string } & InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className="mb-4 text-sm">
      <label htmlFor={inputId} className="mb-1 block font-medium text-preto/80">
        {label}
      </label>
      <input
        id={inputId}
        className="w-full rounded-lg border border-linha bg-white px-3 py-2 outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
        {...props}
      />
    </div>
  );
}

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: { variant?: 'primary' | 'ghost' } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles =
    variant === 'primary'
      ? 'bg-bordo text-offwhite hover:bg-bordo-escuro'
      : 'text-bordo ring-1 ring-linha hover:bg-linha/50 hover:ring-dourado';
  return (
    <button
      className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dourado disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mb-4 rounded-lg bg-bordo/10 px-3 py-2 text-sm text-bordo-escuro">
      {children}
    </p>
  );
}
