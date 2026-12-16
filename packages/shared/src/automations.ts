import { z } from 'zod';

/**
 * Automações (Fase 3 · etapa 3): confirmação de horário, aniversário, pós-atendimento,
 * follow-up do funil e mensagens agendadas. Tudo passa por uma fila com limites
 * (horário de envio, intervalo entre mensagens e teto por dia) para não parecer robô.
 */

export const AUTOMATION_KINDS = ['agendamento', 'confirmacao', 'aniversario', 'pos_atendimento', 'follow_up', 'agendada'] as const;
export type AutomationKind = (typeof AUTOMATION_KINDS)[number];

export const AUTOMATION_KIND_LABELS: Record<AutomationKind, string> = {
  agendamento: 'Mensagem ao agendar',
  confirmacao: 'Lembrete da véspera',
  aniversario: 'Aniversário',
  pos_atendimento: 'Pós-atendimento',
  follow_up: 'Follow-up do funil',
  agendada: 'Mensagem agendada',
};

/** Variáveis aceitas nos textos (além das das respostas rápidas). */
export const AUTOMATION_VARIABLES = [
  { token: '#primeiroNome', label: 'Primeiro nome' },
  { token: '#nome', label: 'Nome completo' },
  { token: '#servico', label: 'Serviço' },
  { token: '#dia', label: 'Hoje, Amanhã ou o dia da semana' },
  { token: '#diaSemana', label: 'Dia da semana (Quarta)' },
  { token: '#dataExtenso', label: 'Data por extenso (9 de Dezembro)' },
  { token: '#data', label: 'Data (09/12)' },
  { token: '#hora', label: 'Hora (15:00)' },
  { token: '#profissional', label: 'Profissional' },
  { token: '#valor', label: 'Valor do serviço (R$ 50,00)' },
] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use o formato 00:00.');

// Textos usados pelo studio (enviados pela Julya). Cada um pode ser editado na tela de Automações.

/** Ao marcar, para cliente nova: confirmação com as políticas de atendimento e o endereço. */
export const BOOKING_FIRST_TEXT = `#primeiroNome, seu horário está confirmado para dia (#diaSemana) #dataExtenso às #hora com a profissional #profissional. 💖

Políticas de Atendimento 🚨

• Pontualidade – Toleramos até 10 minutos de atraso.
• Reagendamentos ou cancelamentos – quando é solicitado após o envio do lembrete é necessário o pagamento de 100% do valor do serviço para garantir um novo horário e compensar o período que ficamos ociosos.
• Não comparecimento sem aviso – É cobrado o valor integral do procedimento.
• Acompanhantes – Para seu conforto e pela limitação de espaço, pedimos que venha sem acompanhantes.

✨ Este é o seu momento de relaxamento e beleza. Conte conosco para uma experiência única!

Nosso endereço: Rua Halfeld 525 loja 116 - Galeria Comercial Solar (próximo a Mega Vale do calçadão)

- Browtique | Sobrancelhas & Estética`;

/** Opções da pergunta do lembrete (até 20 letras cada: limite dos botões da Meta). */
export const CONFIRM_OPTIONS = ['Sim, confirmo ✅', 'Não, quero remarcar'] as const;

/** Resposta quando a cliente diz que não vem: a equipe assume para remarcar (o horário não muda). */
export const RESCHEDULE_TEXT =
  'Tudo bem, #primeiroNome! 💕 Vamos passar o seu atendimento para a nossa equipe e já já agendamos um novo horário para você.';

/** Ao marcar o retorno (cliente que já veio): o próximo horário e a regra de reagendamento. */
export const NEXT_APPOINTMENT_TEXT = `⏰ Próximo agendamento dia (#diaSemana) #dataExtenso às #hora com a profissional #profissional
Serviço: #servico

Caso precise reagendar o horário, informe com 48h de antecedência, pois se for solicitado após ser enviado o lembrete, será cobrado a taxa de 100% do valor do serviço para garantir a reserva do novo horário e compensar o período que ficamos ociosos.

Até 💖`;

/** Véspera / "Pedir confirmação": lembra, mostra o valor e pede confirmação. O studio usa o mesmo texto para cliente nova e para quem já veio. */
export const FIRST_VISIT_REMINDER_TEXT = `Olá #primeiroNome 💖 Passando pra te lembrar que dia (#dia) #dataExtenso às #hora vc tem um encontro marcado com a profissional #profissional.
Serviço: #servico
Valor: #valor

🚨 Atenção
•Tolerância de atraso: 10 min.
•Reagendamento solicitado próximo do horário é necessário o pagamento de 100% do valor do serviço para garantir um novo horário.

Podemos confirmar?`;

/** Aniversário (texto do studio, lido do vídeo da Julya de 08/12 — conferir). */
export const BIRTHDAY_TEXT = `Oii #primeiroNome!! Tudo bem? Hoje é o seu aniversário e estamos passando pra te desejar um feliz aniversário! 🎉✨ Que seu novo ciclo seja repleto de momentos felizes e muitas realizações.

E para tornar essa data ainda mais especial, *preparamos um PRESENTE para você:* agendando o design de sobrancelhas, você ganha um *(Design de Sobrancelhas 100% gratuito)* para ser utilizado durante todo o mês do seu aniversário 💝

Será um prazer te receber novamente! Vamos resgatar seu presente e agendar um horário? 😊`;

/** Cliente que sumiu (texto do studio, lido do vídeo da Julya de 08/12 — conferir). */
export const INACTIVE_TEXT = `Oii #primeiroNome, tudo bem? ❤️ Aqui é a #atendente da Browtique! Vendo a agenda, percebi que seu último agendamento foi dia #ultimaVisita.

Gostaria de saber se teve algum motivo especial para a sua pausa? Ou se tem alguma sugestão ou feedback que possa nos ajudar a melhorar ainda mais?

Da última vez que você veio, fez #ultimoServico, e queremos garantir que suas experiências futuras sejam sempre melhores. Podemos agendar seu retorno? 💖`;

const longText = (fallback: string) => z.string().trim().min(5).max(2000).default(fallback);

/** De quais profissionais a mensagem sai: null = todas; [] = nenhuma (cada uma manda à mão). */
export const professionalScope = z.array(z.uuid('Profissional inválida.')).max(50).nullable().default(null);

export const automationSettingsSchema = z
  .object({
    /** Pausa tudo na hora (emergência). */
    paused: z.boolean().default(false),
    windowStart: hhmm.default('08:00'),
    windowEnd: hhmm.default('20:00'),
    dailyLimit: z.number().int().min(1).max(1000).default(150),
    /** Intervalo entre duas mensagens automáticas (sorteado entre o mínimo e o máximo). */
    minGapSeconds: z.number().int().min(0).max(3600).default(25),
    maxGapSeconds: z.number().int().min(0).max(3600).default(75),

    /** Logo depois de marcar o horário. */
    booking: z
      .object({
        enabled: z.boolean().default(false),
        /** Cliente nova (primeira vez): políticas de atendimento. */
        firstText: longText(BOOKING_FIRST_TEXT),
        /** Cliente que já veio: lembrete do próximo horário. */
        returnText: longText(NEXT_APPOINTMENT_TEXT),
        professionalIds: professionalScope,
      })
      .prefault({}),

    confirmation: z
      .object({
        enabled: z.boolean().default(false),
        professionalIds: professionalScope,
        /** Horário de envio no dia anterior ao atendimento. */
        sendAt: hhmm.default('10:00'),
        /** Cliente que já veio. */
        text: longText(FIRST_VISIT_REMINDER_TEXT),
        /** Cliente nova (primeiro atendimento). */
        firstVisitText: longText(FIRST_VISIT_REMINDER_TEXT),
        /** Logo depois do lembrete, manda a pergunta com as opções para tocar (Sim / Não). */
        buttons: z.boolean().default(true),
        question: z.string().trim().min(3).max(200).default('Podemos confirmar o seu horário?'),
        thanksText: z.string().trim().max(500).default('Perfeito, #primeiroNome! Horário confirmado ✅ Até lá!'),
        rescheduleText: z
          .string()
          .trim()
          .max(500)
          .default(RESCHEDULE_TEXT),
      })
      .prefault({}),

    birthday: z
      .object({
        enabled: z.boolean().default(false),
        sendAt: hhmm.default('09:00'),
        text: longText(BIRTHDAY_TEXT),
      })
      .prefault({}),

    /** Mensagens prontas que a equipe manda pela agenda (botão WhatsApp do horário). */
    messages: z
      .object({
        inactive: longText(INACTIVE_TEXT),
      })
      .prefault({}),
  })
  .refine((v) => v.windowStart < v.windowEnd, { message: 'O início do horário de envio precisa ser antes do fim.', path: ['windowEnd'] })
  .refine((v) => v.minGapSeconds <= v.maxGapSeconds, { message: 'O intervalo mínimo não pode passar do máximo.', path: ['maxGapSeconds'] });
export type AutomationSettings = z.infer<typeof automationSettingsSchema>;

export const DEFAULT_AUTOMATION_SETTINGS: AutomationSettings = automationSettingsSchema.parse({});

/** Mensagem da regra: texto próprio ou uma resposta rápida (com várias partes, fotos…). */
const ruleMessage = {
  text: z.string().trim().max(1000).default(''),
  quickReplyId: z.uuid().nullable().default(null),
};
const needsMessage = (v: { text: string; quickReplyId: string | null }) => Boolean(v.text) || Boolean(v.quickReplyId);
const MESSAGE_REQUIRED = { message: 'Escreva o texto ou escolha uma resposta rápida.', path: ['text'] };

export const aftercareRuleSchema = z
  .object({
    name: z.string().trim().min(2, 'Dê um nome à regra.').max(60),
    daysAfter: z.number().int().min(0, 'Use 0 ou mais dias.').max(365),
    /** Só para este serviço (null = todos). */
    serviceId: z.uuid().nullable().default(null),
    professionalIds: professionalScope,
    sendAt: hhmm.default('10:00'),
    enabled: z.boolean().default(true),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);
export type AftercareRuleInput = z.infer<typeof aftercareRuleSchema>;

export const followUpRuleSchema = z
  .object({
    stageId: z.uuid('Escolha a etapa.'),
    afterHours: z.number().int().min(1, 'Pelo menos 1 hora.').max(24 * 60),
    /** Para onde o cartão vai depois do envio (null = fica onde está). */
    moveToStageId: z.uuid().nullable().default(null),
    enabled: z.boolean().default(true),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);
export type FollowUpRuleInput = z.infer<typeof followUpRuleSchema>;

export const REPEATS = ['nunca', 'diaria', 'semanal', 'mensal', 'anual'] as const;
export type Repeat = (typeof REPEATS)[number];
export const REPEAT_LABELS: Record<Repeat, string> = {
  nunca: 'Não repetir',
  diaria: 'Todo dia',
  semanal: 'Toda semana',
  mensal: 'Todo mês',
  anual: 'Todo ano',
};

/** Próxima data de uma mensagem que se repete (mesma hora). Mês curto: cai no último dia. */
export function nextRepeat(date: Date, repeat: Repeat): Date | null {
  if (repeat === 'nunca') return null;
  const d = new Date(date);
  if (repeat === 'diaria') d.setUTCDate(d.getUTCDate() + 1);
  else if (repeat === 'semanal') d.setUTCDate(d.getUTCDate() + 7);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    if (repeat === 'mensal') d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCFullYear(d.getUTCFullYear() + 1);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d;
}

export const scheduleMessageSchema = z
  .object({
    dueAt: z.iso.datetime({ offset: true, message: 'Data e hora inválidas.' }),
    repeat: z.enum(REPEATS).default('nunca'),
    ...ruleMessage,
  })
  .refine(needsMessage, MESSAGE_REQUIRED);

export interface AftercareRule extends AftercareRuleInput {
  id: string;
  serviceName: string | null;
  quickReplyTitle: string | null;
}
export interface FollowUpRule extends FollowUpRuleInput {
  id: string;
  stageName: string;
  moveToStageName: string | null;
  funnelName: string;
  quickReplyTitle: string | null;
}

export const QUEUE_STATUSES = ['pendente', 'enviada', 'falhou', 'cancelada'] as const;
export type QueueStatus = (typeof QUEUE_STATUSES)[number];

export interface QueuedMessage {
  id: string;
  kind: AutomationKind;
  phone: string;
  name: string;
  conversationId: string | null;
  preview: string;
  dueAt: string;
  status: QueueStatus;
  /** Motivo do cancelamento/falha ("a cliente respondeu antes", "fora do limite do dia"...). */
  note: string | null;
  sentAt: string | null;
  createdBy: string | null;
  /** Mensagem agendada que se repete. */
  repeat: Repeat;
}

/** Aviso na conversa para a equipe (ex.: "pediu para remarcar"). */
export interface ConversationAttention {
  text: string;
  at: string;
}

/** Troca as variáveis do texto; a que não tiver valor some junto com o espaço antes. */
export function fillTemplate(text: string, vars: Record<string, string | null | undefined>): string {
  return text.replace(/(\s?)#([a-zA-Z]+)\b/g, (whole, space: string, key: string) => {
    if (!(key in vars)) return whole;
    const value = vars[key]?.trim();
    return value ? `${space}${value}` : '';
  });
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** Resposta à confirmação: "1", "sim", "confirmo"… → confirmar; "2", "remarcar", "não posso"… → remarcar. */
export function confirmationAnswer(text: string): 'confirmar' | 'remarcar' | null {
  const t = plain(text).replace(/[!.\s👍✅]+$/u, '');
  if (!t) return null;
  if (/^(1|1️⃣|sim|s|confirmo|confirmado|confirmada|ok|pode ser|confirmar|confirma|beleza|certo)\b/.test(t)) return 'confirmar';
  if (/^(2|2️⃣|nao|n|remarcar|remarca|desmarcar|cancelar|nao vou|nao posso|preciso remarcar)\b/.test(t)) return 'remarcar';
  return null;
}

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
export const weekdayName = (weekday: number) => WEEKDAYS[weekday] ?? '';

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Variáveis de um horário marcado, como aparecem nas mensagens ("(Amanhã) 9 de Dezembro às 09:00"). */
export function appointmentVars(a: {
  name: string;
  service: string;
  priceCents: number;
  professional: string;
  /** Data e hora do horário, no fuso de São Paulo. */
  date: string;
  time: string;
  weekday: number;
  /** Hoje, no fuso de São Paulo (para "Hoje"/"Amanhã"). */
  today: string;
}): Record<string, string> {
  const [, m, d] = a.date.split('-').map(Number) as [number, number, number];
  const diaSemana = capitalize(weekdayName(a.weekday));
  const tomorrow = new Date(`${a.today}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const dia = a.date === a.today ? 'Hoje' : a.date === tomorrow.toISOString().slice(0, 10) ? 'Amanhã' : diaSemana;
  return {
    primeiroNome: a.name.split(' ')[0] ?? a.name,
    nome: a.name,
    servico: a.service,
    // Serviço sem valor cadastrado: não inventa preço para a cliente.
    valor: a.priceCents > 0 ? money.format(a.priceCents / 100).replace(/ /g, ' ') : 'sob consulta',
    data: `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`,
    dataExtenso: `${d} de ${MONTHS[m - 1]}`,
    diaSemana,
    dia,
    hora: a.time,
    profissional: a.professional.split(' ')[0] ?? a.professional,
  };
}

/** Mensagem pronta de um horário (botão WhatsApp na agenda), já com os dados preenchidos. */
export interface AppointmentMessage {
  key: string;
  title: string;
  text: string;
}

/** Dados para abrir a conversa da cliente a partir da agenda. */
export interface AppointmentMessages {
  phone: string;
  clientName: string;
  messages: AppointmentMessage[];
}
