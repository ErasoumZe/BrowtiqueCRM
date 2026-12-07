import { Link } from 'react-router';
import { useAuth } from '../auth';
import { PageTitle } from '../components/ui';
import { buildMenu } from '../menu';

export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const shortcuts = buildMenu(me).filter((m) => m.to !== '/');
  return (
    <section>
      <PageTitle>Olá, {me.name.split(' ')[0]}</PageTitle>
      {shortcuts.length === 0 ? (
        <p className="text-preto/70">
          Você ainda não tem telas liberadas. Fale com a administradora.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                className="block rounded-xl bg-white p-5 font-medium ring-1 ring-linha transition hover:text-bordo hover:ring-dourado"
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
