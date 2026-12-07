import { useEffect } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';
import { buildMenu } from '../menu';

export function Layout() {
  const { me, loading, refresh, logout } = useAuth();
  const location = useLocation();

  // Recarrega as permissões a cada troca de tela: o que a admin desligar some do menu.
  useEffect(() => {
    void refresh();
  }, [location.pathname, refresh]);

  if (loading) return <p className="p-8 text-stone-500">Carregando…</p>;
  if (!me) return <Navigate to="/login" replace />;

  return (
    <div className="min-h-dvh md:flex">
      <nav className="border-b border-areia bg-white md:min-h-dvh md:w-56 md:border-r md:border-b-0">
        <div className="flex items-center justify-between p-4 md:block">
          <p className="font-serif text-xl text-cacau">Browtique</p>
          <p className="text-xs text-stone-500 md:mt-1">{me.name}</p>
        </div>
        <ul className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-0">
          {buildMenu(me).map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `block whitespace-nowrap rounded-lg px-3 py-2 text-sm ${
                    isActive ? 'bg-areia font-medium text-cacau-escuro' : 'hover:bg-areia/50'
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
              className="block w-full whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm text-stone-500 hover:bg-areia/50"
            >
              Sair
            </button>
          </li>
        </ul>
      </nav>
      <main className="flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
