import type { CardMachine, Service, WhatsAppStatus } from '@browtique/shared';
import { Check, ChevronRight, CreditCard, MessageCircle, Tag, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api } from '../../api';

const HIDE_KEY = 'browtique:guia-escondido';

interface Step {
  done: boolean;
  title: string;
  detail: string;
  to: string;
  icon: ReactNode;
}

/**
 * "Para começar" da administradora: o que falta para o sistema funcionar com os dados do studio.
 * Some sozinho quando tudo está feito (ou quando ela esconde).
 */
export function SetupGuide() {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1');

  useEffect(() => {
    if (hidden) return;
    void Promise.all([
      api<Service[]>('/services').catch(() => []),
      api<CardMachine[]>('/card-machines').catch(() => []),
      api<WhatsAppStatus>('/whatsapp/status').catch(() => null),
    ]).then(([services, machines, wa]) => {
      const noPrice = services.filter((s) => s.active && s.priceCents === 0);
      const machine = machines.find(
        (m) => m.active && (m.rates.pix !== null || Object.values(m.rates.debito).some((r) => r !== null)),
      );
      setSteps([
        {
          done: noPrice.length === 0,
          title: 'Valores dos serviços',
          detail:
            noPrice.length === 0
              ? 'Todos os serviços têm valor.'
              : `${noPrice.length === 1 ? 'Falta 1 serviço' : `Faltam ${noPrice.length} serviços`} sem valor: ${noPrice
                  .slice(0, 3)
                  .map((s) => s.name)
                  .join(', ')}${noPrice.length > 3 ? '…' : ''}. Enquanto isso, a cliente vê "sob consulta".`,
          to: '/servicos',
          icon: <Tag className="size-[18px]" />,
        },
        {
          done: Boolean(machine),
          title: 'Maquininha e taxas',
          detail: machine
            ? `${machine.name} cadastrada. O caixa já desconta a taxa.`
            : 'Cadastre a maquininha com as taxas do aplicativo dela: o caixa passa a mostrar quanto cai de verdade.',
          to: '/pagamentos',
          icon: <CreditCard className="size-[18px]" />,
        },
        {
          done: Boolean(wa?.connected),
          title: 'WhatsApp do studio',
          detail: wa?.connected ? 'Conectado.' : 'Conecte o número do studio para conversar, mandar lembretes e usar o robô.',
          to: '/whatsapp',
          icon: <MessageCircle className="size-[18px]" />,
        },
      ]);
    });
  }, [hidden]);

  if (hidden || !steps || steps.every((s) => s.done)) return null;
  const done = steps.filter((s) => s.done).length;

  return (
    <div className="card mb-6 overflow-hidden">
      <div className="flex items-start justify-between gap-4 px-5 pt-5">
        <div>
          <h2 className="text-lg font-semibold">Para começar</h2>
          <p className="text-sm text-tinta/55">
            {done} de {steps.length} prontos · toque em um item para resolver
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(HIDE_KEY, '1');
            setHidden(true);
          }}
          aria-label="Esconder o guia"
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-tinta/40 transition hover:bg-tinta/[0.06] hover:text-tinta"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="mx-5 mt-3 h-1.5 overflow-hidden rounded-full bg-tinta/[0.06]">
        <div className="h-full rounded-full bg-rosa transition-all duration-500 ease-apple" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-3 divide-y divide-linha/60">
        {steps.map((s) => (
          <li key={s.title}>
            <Link to={s.to} className="flex items-center gap-3.5 px-5 py-3.5 transition hover:bg-fundo/70">
              <span
                className={`flex size-9 shrink-0 items-center justify-center rounded-full ${
                  s.done ? 'bg-bordo text-white' : 'bg-rosa-claro/40 text-bordo'
                }`}
              >
                {s.done ? <Check className="size-[18px]" strokeWidth={2.6} /> : s.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block font-medium ${s.done ? 'text-tinta/45 line-through decoration-tinta/25' : ''}`}>{s.title}</span>
                <span className="block text-sm text-tinta/55">{s.detail}</span>
              </span>
              {!s.done && <ChevronRight className="size-[18px] shrink-0 text-tinta/30" />}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
