import { Link } from 'react-router';
import { useAuth } from '../auth';
import { buildMenu } from '../menu';

export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const shortcuts = buildMenu(me).filter((m) => m.to !== '/');
  return (
    <section>
      <h1 className="font-serif text-3xl text-cacau-escuro">Olá, {me.name.split(' ')[0]}</h1>
      {shortcuts.length === 0 ? (
        <p className="mt-4 text-stone-600">
          Você ainda não tem telas liberadas. Fale com a administradora.
        </p>
      ) : (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="block rounded-xl bg-white p-5 ring-1 ring-areia transition hover:ring-cacau"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
