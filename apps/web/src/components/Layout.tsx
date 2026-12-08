import {
  CreditCard,
  Bot,
  Plug,
  Headset,
  Megaphone,
  BotMessageSquare,
  CalendarDays,
  ClipboardList,
  Columns3,
  Clock,
  Ellipsis,
  House,
  LogOut,
  MessageCircle,
  Package,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useIncomingNotifications } from './whatsapp/notify';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { Logo, Monogram } from '../brand/Logo';
import { buildMenu, type MenuItem } from '../menu';
import { Modal } from './Modal';

export const MENU_ICONS: Record<string, LucideIcon> = {
  '/': House,
  '/agenda': CalendarDays,
  '/clientes': Users,
  '/ficha-clinica': ClipboardList,
  '/servicos': Clock,
  '/caixa': Wallet,
  '/estoque': Package,
  '/whatsapp': MessageCircle,
  '/funil': Columns3,
  '/usuarias': UserCog,
  '/permissoes': ShieldCheck,
  '/automacoes': Bot,
  '/robo': BotMessageSquare,
  '/campanhas': Megaphone,
  '/atendimento': Headset,
  '/integracoes': Plug,
  '/pagamentos': CreditCard,
};

/** Itens que cabem na barra de abas do celular; o resto vai para "Mais". */
const TAB_LIMIT = 4;

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')).toUpperCase();
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-rosa-claro/45 text-[13px] font-semibold text-bordo"
    >
      {initials(name)}
    </span>
  );
}

function SidebarLink({ item }: { item: MenuItem }) {
  const Icon = MENU_ICONS[item.to] ?? House;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      title={item.label}
      className={({ isActive }) =>
        `group flex items-center justify-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] lg:justify-start lg:py-2 transition duration-200 ease-apple ${
          isActive ? 'bg-bordo font-medium text-white shadow-sm' : 'text-tinta/75 hover:bg-tinta/[0.05] hover:text-tinta'
        }`
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={`size-[18px] shrink-0 ${isActive ? 'text-white' : 'text-bordo/80'}`} strokeWidth={1.8} />
          <span className="sr-only lg:not-sr-only">{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

function TabLink({ item }: { item: MenuItem }) {
  const Icon = MENU_ICONS[item.to] ?? House;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) =>
        `flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1 text-[10.5px] font-medium transition-colors ${
          isActive ? 'text-bordo' : 'text-tinta/45'
        }`
      }
    >
      <Icon className="size-[22px]" strokeWidth={1.8} />
      <span className="max-w-full truncate px-1">{item.label}</span>
    </NavLink>
  );
}

export function Layout() {
  const { me, loading, refresh, logout } = useAuth();
  useIncomingNotifications(Boolean(me?.screens.includes('whatsapp')));
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);

  // Recarrega as permissões a cada troca de tela: o que a admin desligar some do menu.
  useEffect(() => {
    void refresh();
    setMoreOpen(false);
  }, [location.pathname, refresh]);

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Logo className="h-6 animate-pulse text-bordo/40" />
      </div>
    );
  }
  if (!me) return <Navigate to="/login" replace />;

  const menu = buildMenu(me);
  const tabs = menu.length > TAB_LIMIT + 1 ? menu.slice(0, TAB_LIMIT) : menu;
  const more = menu.length > TAB_LIMIT + 1 ? menu.slice(TAB_LIMIT) : [];

  return (
    <div className="min-h-dvh md:flex">
      {/* Computador: barra lateral translúcida */}
      <aside className="glass sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col border-r border-linha/80 md:flex lg:w-64">
        <div className="flex justify-center px-3 pt-7 pb-6 lg:justify-start lg:px-6 lg:pt-8 lg:pb-7">
          <Monogram className="h-8 text-bordo lg:hidden" />
          <Logo className="hidden h-[27px] text-bordo lg:block" />
        </div>
        <nav aria-label="Menu principal" className="flex-1 overflow-y-auto px-3 [scrollbar-width:thin]">
          <ul className="space-y-0.5">
            {menu.map((item) => (
              <li key={item.to}>
                <SidebarLink item={item} />
              </li>
            ))}
          </ul>
        </nav>
        <div className="m-3 flex flex-col items-center gap-2 rounded-2xl bg-white/70 p-2 ring-1 ring-linha/70 lg:flex-row lg:gap-3 lg:p-3">
          <Avatar name={me.name} />
          <div className="hidden min-w-0 flex-1 lg:block">
            <p className="truncate text-sm font-medium">{me.name}</p>
            <p className="text-xs text-tinta/50">{me.role === 'admin' ? 'Administradora' : 'Equipe'}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            aria-label="Sair"
            title="Sair"
            className="rounded-full p-2 text-tinta/45 transition hover:bg-tinta/[0.06] hover:text-bordo"
          >
            <LogOut className="size-[18px]" strokeWidth={1.8} />
          </button>
        </div>
      </aside>

      {/* Celular: barra superior */}
      <header className="glass sticky top-0 z-30 flex h-14 items-center justify-between border-b border-linha/70 px-4 md:hidden">
        <Logo className="h-[18px] text-bordo" />
        <Avatar name={me.name} />
      </header>

      <main className="min-w-0 flex-1 px-4 pt-6 pb-28 md:px-8 md:pt-10 md:pb-12 lg:px-10">
        <div className="mx-auto max-w-6xl">
          <Outlet />
        </div>
      </main>

      {/* Celular: barra de abas */}
      <nav
        aria-label="Menu principal"
        className="glass fixed inset-x-0 bottom-0 z-30 flex border-t border-linha/70 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {tabs.map((item) => (
          <TabLink key={item.to} item={item} />
        ))}
        {more.length > 0 && (
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={`flex flex-1 flex-col items-center gap-0.5 pt-2 pb-1 text-[10.5px] font-medium ${
              more.some((m) => location.pathname.startsWith(m.to)) ? 'text-bordo' : 'text-tinta/45'
            }`}
          >
            <Ellipsis className="size-[22px]" strokeWidth={1.8} />
            Mais
          </button>
        )}
      </nav>

      {moreOpen && (
        <Modal title="Mais" onClose={() => setMoreOpen(false)}>
          <ul className="list-card">
            {more.map((item) => {
              const Icon = MENU_ICONS[item.to] ?? House;
              return (
                <li key={item.to}>
                  <NavLink to={item.to} className="flex items-center gap-3 px-4 py-3.5">
                    <Icon className="size-5 text-bordo" strokeWidth={1.8} />
                    {item.label}
                  </NavLink>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => void logout()}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-bordo"
              >
                <LogOut className="size-5" strokeWidth={1.8} />
                Sair
              </button>
            </li>
          </ul>
        </Modal>
      )}
    </div>
  );
}
