import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { buildMenu } from '../menu';
import { Wordmark } from './ui';

export function Layout() {
  const { me, loading, refresh, logout } = useAuth();
  const location = useLocation();

  // Recarrega as permissões a cada troca de tela: o que a admin desligar some do menu.
  useEffect(() => {
    void refresh();
  }, [location.pathname, refresh]);

  if (loading) return <p className="p-8 text-preto/60">Carregando…</p>;
  if (!me) return <Navigate to="/login" replace />;

  return (
    <div className="min-h-dvh md:flex">
      <nav className="bg-preto text-offwhite md:min-h-dvh md:w-60">
        <div className="flex items-center justify-between p-4 md:block md:p-6">
          <Wordmark className="text-dourado" />
          <p className="text-xs text-offwhite/60 md:mt-1">{me.name}</p>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:px-3 md:pb-0">
          {buildMenu(me).map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `block whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${
                    isActive
                      ? 'bg-bordo font-medium text-offwhite shadow-[inset_2px_0_0_var(--color-dourado)]'
                      : 'text-offwhite/80 hover:bg-offwhite/10 hover:text-offwhite'
                  }`
                }
              >
                {item.label}
              </NavLink>
            </li>
          ))}
          <li>
            <button
              onClick={() => void logout()}
              className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-offwhite/50 hover:bg-offwhite/10 hover:text-offwhite"
            >
              Sair
            </button>
          </li>
        </ul>
      </nav>
      <main className="min-w-0 flex-1 p-4 md:p-10">
        <Outlet />
      </main>
    </div>
  );
}
