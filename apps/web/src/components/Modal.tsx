import { useEffect, useId, type ReactNode, type SelectHTMLAttributes } from 'react';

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
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-preto/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-offwhite p-5 shadow-xl ring-1 ring-dourado/40 sm:rounded-2xl sm:p-6"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-2xl font-semibold">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg px-2 text-2xl leading-none text-preto/50 hover:text-preto"
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Select({
  label,
  children,
  id,
  ...props
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className="mb-4 text-sm">
      <label htmlFor={selectId} className="mb-1 block font-medium text-preto/80">
        {label}
      </label>
      <select
        id={selectId}
        className="w-full rounded-lg border border-linha bg-white px-3 py-2 outline-none focus:border-dourado focus:ring-2 focus:ring-dourado/30"
        {...props}
      >
        {children}
      </select>
    </div>
  );
}
