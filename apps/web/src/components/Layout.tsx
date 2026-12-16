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
  EyeOff,
  Images,
  LogOut,
  Moon,
  MessageCircle,
  Package,
  ShieldCheck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useIncomingNotifications } from './whatsapp/notify';
import { usePref } from '../prefs';
import { useCallback, useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { Logo, Monogram } from '../brand/Logo';
import { buildMenu, groupMenu, type MenuItem } from '../menu';
import { Modal } from './Modal';
import { NotificationBell } from './NotificationBell';
import { initialsOf } from './ui';
import { clearIntro, hasIntro, IntroSplash } from '../brand/IntroSplash';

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
  '/galeria': Images,
};

/** Itens que cabem na barra de abas do celular; o resto vai para "Mais". */
const TAB_LIMIT = 4;

const initials = initialsOf;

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

/** Menu aberto (com nomes) a partir de 1024 px; recolhido mostra só os ícones, como no tablet. */
function SidebarLink({ item, wide }: { item: MenuItem; wide: boolean }) {
  const Icon = MENU_ICONS[item.to] ?? House;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      title={item.label}
      className={({ isActive }) =>
        `group flex items-center justify-center gap-3 rounded-[10px] px-3 py-2.5 text-[14px] transition duration-200 ease-apple ${
          wide ? 'lg:justify-start lg:py-2' : ''
        } ${isActive ? 'bg-bordo font-medium text-white shadow-sm' : 'text-tinta/75 hover:bg-tinta/[0.05] hover:text-tinta'}`
      }
    >
      {({ isActive }) => (
        <>
          <Icon className={`size-[18px] shrink-0 ${isActive ? 'text-white' : 'text-bordo/80'}`} strokeWidth={1.8} />
          <span className={`sr-only whitespace-nowrap ${wide ? 'lg:not-sr-only' : ''}`}>{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

const COLLAPSE_KEY = 'browtique:menu-recolhido';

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
  // Menu lateral recolhido (clica na logo para abrir/fechar); lembra a escolha neste aparelho.
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const toggleMenu = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
  };
  const wide = !collapsed;
  // Abertura com a logo animada, logo depois do login.
  const [intro, setIntro] = useState(hasIntro);
  const endIntro = useCallback(() => {
    clearIntro();
    setIntro(false);
  }, []);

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
      {intro && <IntroSplash onDone={endIntro} />}
      {/* Computador: barra lateral translúcida */}
      <aside
        className={`glass sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col overflow-hidden border-r border-linha/80 transition-[width] duration-300 ease-apple md:flex ${
          wide ? 'lg:w-64' : ''
        }`}
      >
        <div className={`flex justify-center px-3 pt-7 pb-6 ${wide ? 'lg:justify-start lg:px-6 lg:pt-8 lg:pb-7' : ''}`}>
          <button
            type="button"
            onClick={toggleMenu}
            aria-label={wide ? 'Recolher menu' : 'Abrir menu'}
            aria-expanded={wide}
            title={wide ? 'Recolher menu' : 'Abrir menu'}
            className="-m-1.5 rounded-xl p-1.5 transition hover:bg-tinta/[0.05] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rosa/25"
          >
            <Monogram className={`h-8 text-bordo ${wide ? 'lg:hidden' : ''}`} />
            <Logo className={`hidden h-[27px] text-bordo ${wide ? 'lg:block' : ''}`} />
          </button>
        </div>
        <nav aria-label="Menu principal" className="flex-1 space-y-2.5 overflow-y-auto px-3 pb-2 [scrollbar-width:thin]">
          {/* Blocos como nos Ajustes do iPhone */}
          {groupMenu(menu).map((group) => (
            <ul key={group[0]!.group} className="space-y-0.5 rounded-2xl bg-white/65 p-1 ring-1 ring-linha/60">
              {group.map((item) => (
                <li key={item.to}>
                  <SidebarLink item={item} wide={wide} />
                </li>
              ))}
            </ul>
          ))}
        </nav>
        <div className={`mx-3 -mb-1 flex flex-col items-center gap-1 ${wide ? 'lg:flex-row lg:justify-end' : ''}`}>
          <NotificationBell />
          <PrefButtons />
        </div>
        <div
          className={`m-3 flex flex-col items-center gap-2 rounded-2xl bg-white/70 p-2 ring-1 ring-linha/70 ${
            wide ? 'lg:flex-row lg:gap-3 lg:p-3' : ''
          }`}
        >
          <Avatar name={me.name} />
          <div className={`hidden min-w-0 flex-1 ${wide ? 'lg:block' : ''}`}>
            <p className="truncate text-sm font-medium">{me.name}</p>
            <p className="text-xs text-tinta/50">{me.role === 'admin' ? 'Admin' : 'Equipe'}</p>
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
        <div className="flex items-center gap-1">
          <NotificationBell />
          <Avatar name={me.name} />
        </div>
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
          <div className="space-y-3">
          {groupMenu(more).map((group) => (
            <ul key={group[0]!.group} className="list-card">
              {group.map((item) => {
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
            </ul>
          ))}
          <ul className="list-card">
            <PrefRows />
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
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Botões do rodapé do menu: modo privacidade e tema escuro (ficam salvos neste aparelho). */
function PrefButtons() {
  const [dark, toggleDark] = usePref('escuro');
  const [priv, togglePriv] = usePref('privacidade');
  const cls = (on: boolean) =>
    `rounded-full p-2 transition hover:bg-tinta/[0.06] ${on ? 'bg-tinta/[0.08] text-bordo' : 'text-tinta/45 hover:text-tinta'}`;
  return (
    <>
      <button type="button" onClick={togglePriv} aria-pressed={priv} aria-label="Modo privacidade" title="Modo privacidade (borra nomes e mensagens)" className={cls(priv)}>
        <EyeOff className="size-[18px]" strokeWidth={1.8} />
      </button>
      <button type="button" onClick={toggleDark} aria-pressed={dark} aria-label="Tema escuro" title="Tema escuro" className={cls(dark)}>
        <Moon className="size-[18px]" strokeWidth={1.8} />
      </button>
    </>
  );
}

function PrefRows() {
  const [dark, toggleDark] = usePref('escuro');
  const [priv, togglePriv] = usePref('privacidade');
  const row = (label: string, Icon: typeof Moon, on: boolean, toggle: () => void) => (
    <li>
      <button type="button" role="switch" aria-checked={on} onClick={toggle} className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
        <Icon className="size-5 text-bordo/80" strokeWidth={1.8} />
        <span className="flex-1">{label}</span>
        <span className={`relative h-6 w-10 rounded-full transition ${on ? 'bg-bordo' : 'bg-tinta/15'}`}>
          <span className={`absolute top-0.5 size-5 rounded-full bg-offwhite shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
        </span>
      </button>
    </li>
  );
  return (
    <>
      {row('Modo privacidade', EyeOff, priv, togglePriv)}
      {row('Tema escuro', Moon, dark, toggleDark)}
    </>
  );
}
