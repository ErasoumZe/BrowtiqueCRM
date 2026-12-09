import { ChevronLeft, ChevronRight, Eye, EyeOff, Search } from 'lucide-react';
import { Link } from 'react-router';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { Logo } from '../brand/Logo';

export function PageTitle({
  children,
  subtitle,
  actions,
}: {
  children: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] font-semibold leading-tight md:text-[34px]">{children}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-tinta/55">{subtitle}</p>}
      </div>
      {actions && (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto [&>*]:grow [&>*]:basis-auto [&>*]:justify-center [&>*]:whitespace-nowrap sm:[&>*]:grow-0">{actions}</div>
      )}
    </header>
  );
}

export function SectionTitle({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-3 mt-10 flex items-center justify-between gap-3 first:mt-0">
      <h2 className="text-xl font-semibold">{children}</h2>
      {actions}
    </div>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-offwhite p-5">
      {/* Luzes suaves da paleta ao fundo, numa camada própria: assim o cartão não desliza quando o celular foca um campo. */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-rosa-claro/50 blur-3xl" />
        <div className="absolute -right-40 -bottom-48 h-[32rem] w-[32rem] rounded-full bg-rosa/25 blur-3xl" />
      </div>
      <div className="relative w-full max-w-[400px] rounded-[28px] bg-white/80 p-8 shadow-float ring-1 ring-white/60 backdrop-blur-2xl sm:p-10">
        <Logo className="mx-auto h-7 text-bordo" />
        <h1 className="mt-8 text-center text-2xl font-semibold">{title}</h1>
        {subtitle && <p className="mt-1 text-center text-tinta/55">{subtitle}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

const inputBase =
  'h-11 w-full rounded-xl border border-linha bg-white px-3.5 text-[15px] text-tinta outline-none transition placeholder:text-tinta/35 focus:border-rosa focus:ring-4 focus:ring-rosa/15 disabled:bg-fundo';

export function Field({
  label,
  id,
  hint,
  ...props
}: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <div className="mb-4">
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-tinta/70">
        {label}
      </label>
      <input id={inputId} className={inputBase} {...props} />
      {hint && <p className="mt-1 text-xs text-tinta/45">{hint}</p>}
    </div>
  );
}

export { inputBase };

/**
 * Linha que desliza para o lado (filtros, etiquetas): esmaece na borda quando tem mais coisa,
 * rola com a roda do mouse e mostra setinhas no computador. No celular, é só arrastar.
 */
export function ScrollRow({ children, className = '', label }: { children: ReactNode; className?: string; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    // Roda do mouse (para cima/baixo) vira rolagem para o lado.
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener('wheel', onWheel);
    };
  }, [update, children]);
  const mask = `linear-gradient(to right, ${edges.left ? 'transparent, #000 28px' : '#000, #000'}, ${edges.right ? '#000 calc(100% - 28px), transparent' : '#000, #000'})`;
  const nudge = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: 'smooth' });
  // Setinhas ao lado da linha (nunca por cima dos botões); só no computador e só quando há mais para ver.
  const arrow =
    'hidden size-7 shrink-0 items-center justify-center rounded-full bg-white text-tinta/60 shadow-card ring-1 ring-linha/80 transition hover:text-bordo pointer-fine:flex';
  return (
    <div className="flex items-center gap-1.5">
      {edges.left && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => nudge(-1)} className={arrow}>
          <ChevronLeft className="size-4" />
        </button>
      )}
      <div
        ref={ref}
        role="tablist"
        aria-label={label}
        onScroll={update}
        style={{ maskImage: mask, WebkitMaskImage: mask }}
        className={`flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      >
        {children}
      </div>
      {edges.right && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => nudge(1)} className={arrow}>
          <ChevronRight className="size-4" />
        </button>
      )}
    </div>
  );
}

/** Campo de senha com o olhinho para mostrar/esconder. */
export function PasswordField({
  label,
  id,
  hint,
  ...props
}: { label: string; hint?: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [visible, setVisible] = useState(false);
  return (
    <div className="mb-4">
      <label htmlFor={inputId} className="mb-1.5 block text-[13px] font-medium text-tinta/70">
        {label}
      </label>
      <div className="relative">
        <input id={inputId} type={visible ? 'text' : 'password'} className={`${inputBase} pr-12`} {...props} />
        <button
          type="button"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? 'Esconder senha' : 'Mostrar senha'}
          aria-pressed={visible}
          className="absolute top-1/2 right-1.5 flex size-9 -translate-y-1/2 items-center justify-center rounded-lg text-tinta/45 transition hover:bg-tinta/[0.05] hover:text-bordo focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rosa/25"
        >
          {visible ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
        </button>
      </div>
      {hint && <p className="mt-1 text-xs text-tinta/45">{hint}</p>}
    </div>
  );
}

export function SearchField(props: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative mb-5">
      <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-tinta/40" />
      <input
        type="search"
        className="h-11 w-full rounded-xl bg-tinta/[0.05] pr-4 pl-10 text-[15px] outline-none transition placeholder:text-tinta/40 focus:bg-white focus:ring-4 focus:ring-rosa/15 focus:outline-none"
        {...props}
      />
    </div>
  );
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: {
  variant?: 'primary' | 'ghost' | 'quiet';
  size?: 'md' | 'lg';
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const styles = {
    primary: 'bg-bordo text-white shadow-sm hover:bg-bordo-escuro',
    ghost: 'bg-tinta/[0.06] text-tinta hover:bg-tinta/[0.1]',
    quiet: 'text-bordo hover:bg-bordo/[0.06]',
  }[variant];
  const sizes = size === 'lg' ? 'h-12 px-6 text-[15px]' : 'h-10 px-4.5 text-sm';
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap transition duration-200 ease-apple active:scale-[0.97] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rosa/30 disabled:pointer-events-none disabled:opacity-45 ${sizes} ${styles} ${className}`}
      {...props}
    />
  );
}

export function Alert({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={`mb-4 rounded-xl px-4 py-3 text-sm ${
        tone === 'error' ? 'bg-bordo/[0.07] text-bordo' : 'bg-rosa-claro/30 text-tinta'
      }`}
    >
      {children}
    </p>
  );
}

/** Controle segmentado (como no iOS/macOS). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-xl bg-tinta/[0.06] p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={`rounded-[9px] px-4 py-1.5 text-sm font-medium transition duration-200 ease-apple ${
            value === o.value ? 'bg-white text-tinta shadow-sm' : 'text-tinta/55 hover:text-tinta'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Chave liga/desliga no padrão iOS. */
export function Switch({
  checked,
  label,
  disabled,
  onChange,
}: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full transition-colors duration-300 ease-apple focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rosa/30 disabled:opacity-50 ${
        checked ? 'bg-bordo' : 'bg-tinta/15'
      }`}
    >
      <span
        className={`inline-block size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-transform duration-300 ease-apple ${
          checked ? 'translate-x-[22px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

/** Voltar no estilo iOS: seta + nome da tela anterior. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="-ml-1.5 mb-4 inline-flex items-center gap-0.5 rounded-full py-1 pr-3 pl-1 text-[15px] font-medium text-bordo transition hover:bg-bordo/[0.06]"
    >
      <ChevronLeft className="size-5" strokeWidth={2.2} />
      {children}
    </Link>
  );
}

/** Iniciais do nome: primeira e última palavra que começam com letra ("TESTE Sistema (apagar)" → "TS"). */
export function initialsOf(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}]+/u, ''))
    .filter((w) => /^\p{L}/u.test(w));
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? (words.at(-1)?.[0] ?? '') : '')).toUpperCase();
}

/** Avatar com iniciais. className troca tamanho e fonte (padrão: size-10 text-[13px]). */
export function Initials({ name, className = 'size-10 text-[13px]' }: { name: string; className?: string }) {
  const text = initialsOf(name);
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-rosa-claro/60 to-offwhite font-semibold text-bordo ${className}`}
    >
      {text}
    </span>
  );
}

/** Linha de lista com avatar, título, detalhe e seta (como nos Ajustes do iPhone). */
export function ListRow({
  to,
  title,
  detail,
  trailing,
}: {
  to: string;
  title: string;
  detail?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <li>
      <Link to={to} className="group flex items-center gap-3.5 px-4 py-3 transition hover:bg-fundo">
        <Initials name={title} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{title}</span>
          {detail && <span className="block truncate text-sm text-tinta/50">{detail}</span>}
        </span>
        {trailing}
        <ChevronRight className="size-[18px] shrink-0 text-tinta/25 transition group-hover:text-bordo" />
      </Link>
    </li>
  );
}

export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center text-tinta/55">
      {icon && <span className="text-rosa">{icon}</span>}
      <div className="max-w-sm">{children}</div>
    </div>
  );
}
