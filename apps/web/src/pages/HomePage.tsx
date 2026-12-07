import { todaySp } from '@browtique/shared';
import { ChevronRight, House } from 'lucide-react';
import { Link } from 'react-router';
import { useAuth } from '../auth';
import { formatLongDate } from '../catalog';
import { MENU_ICONS } from '../components/Layout';
import { Empty, PageTitle } from '../components/ui';
import { buildMenu } from '../menu';

const DESCRIPTIONS: Record<string, string> = {
  '/agenda': 'Horários do dia e da semana',
  '/clientes': 'Cadastro, busca e histórico',
  '/ficha-clinica': 'Anamnese, fotos e autorizações',
  '/servicos': 'Serviços, equipe e expediente',
  '/caixa': 'Entradas, saídas e repasses',
  '/estoque': 'Cosméticos e vendas',
  '/whatsapp': 'Conversas com as clientes',
  '/funil': 'Etapas de cada contato até agendar',
  '/usuarias': 'Quem acessa o sistema',
  '/permissoes': 'O que cada pessoa vê',
  '/automacoes': 'Confirmações, aniversários e follow-ups',
};

function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat('pt-BR', { hour: 'numeric', hour12: false, timeZone: 'America/Sao_Paulo' }).format(new Date()),
  );
  if (hour < 12) return 'Bom dia';
  if (hour < 18) return 'Boa tarde';
  return 'Boa noite';
}

export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const shortcuts = buildMenu(me).filter((m) => m.to !== '/');
  const today = formatLongDate(todaySp());

  return (
    <section>
      <PageTitle subtitle={today.charAt(0).toUpperCase() + today.slice(1)}>
        {greeting()}, {me.name.split(' ')[0]}
      </PageTitle>
      {shortcuts.length === 0 ? (
        <Empty icon={<House className="size-8" strokeWidth={1.5} />}>
          Você ainda não tem telas liberadas. Fale com a administradora.
        </Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shortcuts.map((item) => {
            const Icon = MENU_ICONS[item.to] ?? House;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="card group flex items-center gap-4 p-5 transition duration-300 ease-apple hover:-translate-y-0.5 hover:shadow-float"
                >
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rosa-claro/50 to-offwhite text-bordo">
                    <Icon className="size-[22px]" strokeWidth={1.7} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{item.label}</span>
                    <span className="block truncate text-sm text-tinta/50">{DESCRIPTIONS[item.to]}</span>
                  </span>
                  <ChevronRight className="size-5 text-tinta/25 transition group-hover:translate-x-0.5 group-hover:text-bordo" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
