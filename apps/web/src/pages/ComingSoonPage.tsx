import type { Screen } from '@browtique/shared';
import { useAuth } from '../auth';
import { PageTitle } from '../components/ui';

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
    return <p className="text-preto/70">Você não tem acesso a esta tela.</p>;
  }
  return (
    <section>
      <PageTitle>{title}</PageTitle>
      <p className="text-preto/70">Esta tela chega na etapa {etapa}.</p>
    </section>
  );
}
