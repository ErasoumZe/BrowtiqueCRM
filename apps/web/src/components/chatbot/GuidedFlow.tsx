import type { AiStatus, ChatbotSettings, GuidedSettings } from '@browtique/shared';
import { CalendarCheck, CalendarClock, Cake, ChevronDown, Headset, HeartHandshake, ListChecks, Play, Sparkles, UserRound, UserRoundCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { TemplateField } from '../../pages/AutomationsPage';
import { Field, Switch } from '../ui';
import { Block } from './FlowBlock';

/** Etapas da conversa guiada mostradas no quadro (em ordem) e as saídas (atendente, IA). */
export type GuidedBlockId = 'saudacao' | 'nome' | 'servico' | 'cliente' | 'periodo' | 'horarios' | 'nascimento' | 'marcado' | 'atendente' | 'ia';

const NAME = ['#primeiroNome'];

interface StepInfo {
  id: GuidedBlockId;
  title: string;
  icon: ReactNode;
  chip: string;
  text: (s: ChatbotSettings) => string;
}

const STEPS: StepInfo[] = [
  { id: 'saudacao', title: 'Saudação', icon: <Play className="size-4" />, chip: 'bg-bordo text-white', text: (s) => s.guided.greeting },
  { id: 'nome', title: 'Nome', icon: <UserRound className="size-4" />, chip: 'bg-rosa-claro/40 text-bordo', text: (s) => s.guided.askName },
  { id: 'servico', title: 'Serviço', icon: <ListChecks className="size-4" />, chip: 'bg-rosa-claro/40 text-bordo', text: (s) => s.guided.askService },
  {
    id: 'cliente',
    title: 'Já é cliente?',
    icon: <UserRoundCheck className="size-4" />,
    chip: 'bg-rosa-claro/40 text-bordo',
    text: (s) => s.guided.askReturning,
  },
  { id: 'periodo', title: 'Dia e período', icon: <CalendarClock className="size-4" />, chip: 'bg-rosa-claro/40 text-bordo', text: (s) => s.guided.askPeriod },
  {
    id: 'horarios',
    title: 'Horários livres',
    icon: <CalendarCheck className="size-4" />,
    chip: 'bg-emerald-100 text-emerald-800',
    text: (s) => s.guided.slotsIntro,
  },
  {
    id: 'nascimento',
    title: 'Data de nascimento',
    icon: <Cake className="size-4" />,
    chip: 'bg-emerald-100 text-emerald-800',
    text: () => 'Só cliente nova, para finalizar o cadastro',
  },
  { id: 'marcado', title: 'Marcado ✅', icon: <HeartHandshake className="size-4" />, chip: 'bg-emerald-100 text-emerald-800', text: (s) => s.bookedText },
];

export function GuidedBoard({
  settings: s,
  selected,
  onSelect,
  aiReady,
}: {
  settings: ChatbotSettings;
  selected: GuidedBlockId | null;
  onSelect: (id: GuidedBlockId) => void;
  aiReady: boolean;
}) {
  return (
    <div className="flex items-start gap-10">
      <div className="flex flex-col items-center">
        {STEPS.map((step, i) => (
          <div key={step.id} className="flex flex-col items-center">
            {i > 0 && (
              <span className="flex h-7 flex-col items-center" aria-hidden>
                <span className="w-px flex-1 bg-tinta/25" />
                <ChevronDown className="-mt-1.5 size-3.5 text-tinta/40" />
              </span>
            )}
            <Block
              selected={selected === step.id}
              onSelect={() => onSelect(step.id)}
              badge={i > 0 && i < 5 ? String(i) : undefined}
              chip={step.chip}
              icon={step.icon}
              title={step.title}
              text={step.text(s)}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-4 pt-1">
        <p className="w-56 text-[12px] leading-snug text-tinta/50">
          Em qualquer etapa, a conversa vai para a atendente quando a cliente fala de <b>saúde</b>, pede uma <b>pessoa</b> ou o robô não entende{' '}
          <b>duas vezes</b>.
        </p>
        <Block
          selected={selected === 'atendente'}
          onSelect={() => onSelect('atendente')}
          chip="bg-sky-100 text-sky-800"
          icon={<Headset className="size-4" />}
          title="Atendente"
          text={`Avisa que responde em até ${s.guided.waitMinutes} min; se demorar, pede um instantinho`}
        />
        <Block
          selected={selected === 'ia'}
          onSelect={() => onSelect('ia')}
          chip="bg-violet-100 text-violet-800"
          icon={<Sparkles className="size-4" />}
          title="Ajuda da IA"
          text={!s.guided.useAi ? 'Desligada: só regras' : aiReady ? 'Ligada: entende frases livres' : 'Ligada, mas falta a chave no servidor'}
        />
      </div>
    </div>
  );
}

export function GuidedPanel({
  step,
  settings: s,
  set,
  aiStatus,
}: {
  step: GuidedBlockId;
  settings: ChatbotSettings;
  set: (patch: Partial<ChatbotSettings>) => void;
  aiStatus: AiStatus | null;
}) {
  const g = s.guided;
  const setG = (patch: Partial<GuidedSettings>) => set({ guided: { ...g, ...patch } });
  const info = (t: ReactNode) => <p className="mb-4 text-[13px] text-tinta/55">{t}</p>;
  const title = (t: string) => <h3 className="mb-1 font-semibold">{t}</h3>;

  switch (step) {
    case 'saudacao':
      return (
        <>
          {title('Saudação')}
          {info(
            <>
              Primeira mensagem do robô, logo seguida da pergunta do nome. Se a cliente veio de um anúncio com mensagem pronta (ex.: "Quero saber sobre Design
              com Henna"), o robô já entende o serviço e não pergunta de novo.
            </>,
          )}
          <TemplateField label="Saudação" value={g.greeting} onChange={(greeting) => setG({ greeting })} variables={[]} rows={3} />
        </>
      );
    case 'nome':
      return (
        <>
          {title('Nome')}
          {info(
            'Aceita só o primeiro nome. Respostas como "tudo bem", "oi", "sim" ou "quero saber o valor" não contam como nome: o robô pergunta de novo, com simpatia.',
          )}
          <TemplateField label="Pergunta do nome" value={g.askName} onChange={(askName) => setG({ askName })} variables={[]} rows={2} />
          <TemplateField
            label='Quando a resposta não é um nome ("tudo bem")'
            value={g.askNameAgain}
            onChange={(askNameAgain) => setG({ askNameAgain })}
            variables={[]}
            rows={2}
          />
        </>
      );
    case 'servico':
      return (
        <>
          {title('Serviço')}
          {info(
            'A lista numerada dos serviços entra sozinha, do cadastro (Serviços e horários). A cliente pode responder o número ou o nome ("henna", "buço").',
          )}
          <TemplateField label="Pergunta do serviço" value={g.askService} onChange={(askService) => setG({ askService })} variables={NAME} rows={2} />
        </>
      );
    case 'cliente':
      return (
        <>
          {title('Já é cliente?')}
          {info('Vai com as opções "1. Já sou cliente" e "2. Primeira vez". Se o número já está cadastrado, o robô pula esta pergunta e a do nome.')}
          <TemplateField label="Pergunta" value={g.askReturning} onChange={(askReturning) => setG({ askReturning })} variables={NAME} rows={2} />
        </>
      );
    case 'periodo':
      return (
        <>
          {title('Dia e período')}
          {info('Entende "sábado de manhã", "amanhã à tarde", "20/12", "qualquer dia", "à noite"… Se a cliente já disse o dia antes, o robô não pergunta.')}
          <TemplateField label="Pergunta" value={g.askPeriod} onChange={(askPeriod) => setG({ askPeriod })} variables={NAME} rows={2} />
        </>
      );
    case 'horarios':
      return (
        <>
          {title('Horários livres')}
          {info(
            'O robô procura na agenda (próximas 3 semanas) até 3 horários que combinam com o que ela pediu, mais a opção "Outro dia ou horário (falar com uma atendente)". Se nada combinar, mostra os mais próximos.',
          )}
          <TemplateField label="Antes da lista de horários" value={g.slotsIntro} onChange={(slotsIntro) => setG({ slotsIntro })} variables={NAME} rows={2} />
        </>
      );
    case 'nascimento':
      return (
        <>
          {title('Data de nascimento')}
          {info(
            'Só para cliente nova, depois que ela escolhe o horário: o cadastro precisa da data (e assim o studio lembra do aniversário). Cliente já cadastrada é marcada direto.',
          )}
        </>
      );
    case 'marcado':
      return (
        <>
          {title('Horário marcado')}
          {info(
            'Mensagem quando o robô marca na agenda. Depois saem também as mensagens de Automações (políticas, lembrete na véspera), se estiverem ligadas.',
          )}
          <TemplateField label="Horário marcado pelo robô" value={s.bookedText} onChange={(bookedText) => set({ bookedText })} rows={3} />
        </>
      );
    case 'atendente':
      return (
        <>
          {title('Atendente')}
          {info(
            'A cliente sabe quanto vai esperar, a equipe recebe um aviso urgente no sino com o resumo (nome, serviço, dia preferido) e, se ninguém responder no tempo combinado, o robô pede um instantinho e avisa de novo.',
          )}
          <TemplateField
            label="Ao chamar a atendente"
            value={g.waitText}
            onChange={(waitText) => setG({ waitText })}
            variables={['#primeiroNome', '#minutos']}
            rows={3}
          />
          <Field
            label="Tempo prometido de resposta (minutos)"
            type="number"
            min={2}
            max={120}
            value={g.waitMinutes}
            onChange={(e) => setG({ waitMinutes: Number(e.target.value) || 10 })}
          />
          <TemplateField
            label="Se ninguém responder nesse tempo"
            value={g.stillWaitingText}
            onChange={(stillWaitingText) => setG({ stillWaitingText })}
            variables={NAME}
            rows={2}
          />
        </>
      );
    case 'ia':
      return (
        <>
          {title('Ajuda da IA')}
          <label className="mb-3 flex items-center justify-between gap-3 text-sm">
            <span>Usar IA para entender frases livres</span>
            <Switch checked={g.useAi} label="Usar IA na conversa guiada" onChange={() => setG({ useAi: !g.useAi })} />
          </label>
          {aiStatus && !aiStatus.configured && g.useAi && (
            <p className="mb-3 rounded-xl bg-rosa-claro/30 p-3 text-[13px] text-bordo">
              Falta a chave GEMINI_API_KEY no servidor. Enquanto isso, o robô funciona só por regras.
            </p>
          )}
          {info(
            <>
              As regras resolvem quase tudo. A IA só entra quando a cliente escreve algo que as regras não entenderam (ex.: "pode ser no fim de semana cedinho")
              ou faz uma pergunta no meio ("quanto custa?"), respondendo com a base de conhecimento.
            </>,
          )}
          <ul className="mb-2 list-disc space-y-1 pl-5 text-[13px] text-tinta/65">
            <li>Vai só a última mensagem da cliente, sem histórico e sem o número dela.</li>
            <li>Telefones, e-mails e links são apagados antes de enviar.</li>
            <li>Assunto de saúde (alergia, gravidez, remédios…) nunca vai para a IA: a conversa passa direto para a equipe.</li>
            <li>Se a IA falhar ou o limite grátis acabar, o robô segue pelas regras.</li>
          </ul>
        </>
      );
  }
}
