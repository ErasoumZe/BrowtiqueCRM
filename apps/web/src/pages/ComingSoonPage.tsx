import type { Screen } from '@browtique/shared';
import { useAuth } from '../auth';

export function ComingSoonPage({
  screen,
  title,
  etapa,
}: {
  screen: Screen;
  title: string;
  etapa: number;
}) {
  const { me } = useAuth();
  if (!me?.screens.includes(screen)) {
    return <p className="text-stone-600">Você não tem acesso a esta tela.</p>;
  }
  return (
    <section>
      <h1 className="font-serif text-3xl text-cacau-escuro">{title}</h1>
      <p className="mt-4 text-stone-600">Esta tela chega na etapa {etapa}.</p>
    </section>
  );
}
