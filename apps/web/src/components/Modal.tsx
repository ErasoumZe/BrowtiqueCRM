import { X } from 'lucide-react';
import { useEffect, useId, type ReactNode, type SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';

/**
 * Painel sobre a tela: folha que sobe no celular, janela central no computador.
 * Desenhado direto no <body> (portal): assim nunca fica dentro de outro formulário da página.
 */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-tinta/25 backdrop-blur-[6px] sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-float sm:rounded-[28px] sm:p-7"
      >
        <div className="mx-auto mb-4 h-1.5 w-10 rounded-full bg-tinta/15 sm:hidden" aria-hidden />
        <div className="mb-5 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-[22px] font-semibold leading-tight">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-tinta/[0.06] text-tinta/60 transition hover:bg-tinta/[0.1] hover:text-tinta"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const CHEVRON =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23590725' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";

export function Select({
  label,
  children,
  id,
  style,
  ...props
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className="mb-4">
      <label htmlFor={selectId} className="mb-1.5 block text-[13px] font-medium text-tinta/70">
        {label}
      </label>
      <select
        id={selectId}
        style={{ backgroundImage: CHEVRON, ...style }}
        className="h-11 w-full appearance-none rounded-xl border border-linha bg-white bg-[length:12px] bg-[right_14px_center] bg-no-repeat pr-9 pl-3.5 text-[15px] outline-none transition focus:border-rosa focus:ring-4 focus:ring-rosa/15"
        {...props}
      >
        {children}
      </select>
    </div>
  );
}
