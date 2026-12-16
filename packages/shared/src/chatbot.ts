import { z } from 'zod';

/**
 * Robô de atendimento (Fase 3 · etapa 4): menu em números, palavras-chave, agendamento pelo robô
 * e "falar com atendente". Fica quieto quando alguém da equipe respondeu há pouco.
 */

export const BOT_ACTIONS = ['texto', 'submenu', 'agendar', 'precos', 'atendente'] as const;
export type BotAction = (typeof BOT_ACTIONS)[number];
export const BOT_ACTION_LABELS: Record<BotAction, string> = {
  texto: 'Responder com um texto',
  submenu: 'Abrir outro menu (com opções)',
  agendar: 'Agendar horário',
  precos: 'Mandar os serviços e valores (do cadastro)',
  atendente: 'Falar com uma atendente',
};
/** Até quantos níveis de menu dentro de menu. */
export const BOT_MAX_DEPTH = 3;

const reply = {
  text: z.string().trim().max(2000).default(''),
  quickReplyId: z.uuid().nullable().default(null),
};

export interface BotOption {
  label: string;
  action: BotAction;
  /** Resposta (texto) ou, no submenu, a frase que vem antes das opções. */
  text: string;
  quickReplyId: string | null;
  /** Opções do submenu. */
  options: BotOption[];
}

export const botOptionSchema: z.ZodType<BotOption, unknown> = z.lazy(() =>
  z
    .object({
      label: z.string().trim().min(1, 'Escreva o nome da opção.').max(60),
      action: z.enum(BOT_ACTIONS),
      ...reply,
      options: z.array(botOptionSchema).max(9).default([]),
    })
    .refine((o) => o.action !== 'texto' || Boolean(o.text) || Boolean(o.quickReplyId), {
      message: 'Escreva a resposta ou escolha uma resposta rápida.',
      path: ['text'],
    })
    .refine((o) => o.action !== 'submenu' || o.options.length > 0, { message: 'Adicione as opções do submenu.', path: ['options'] }),
);

/** Opções do menu em que a cliente está (caminho = números escolhidos até ali). */
export function optionsAt(root: BotOption[], path: number[]): BotOption[] {
  let list = root;
  for (const i of path) {
    const next = list[i];
    if (!next || next.action !== 'submenu') return root;
    list = next.options;
  }
  return list;
}

export const botKeywordSchema = z
  .object({
    /** Palavras separadas por vírgula ("preço, valor, quanto custa"). */
    words: z.array(z.string().trim().min(2).max(40)).min(1, 'Escreva pelo menos uma palavra.').max(20),
    ...reply,
  })
  .refine((k) => Boolean(k.text) || Boolean(k.quickReplyId), { message: 'Escreva a resposta ou escolha uma resposta rápida.', path: ['text'] });
export type BotKeyword = z.infer<typeof botKeywordSchema>;

export const DEFAULT_BOT_OPTIONS: BotOption[] = [
  { label: 'Agendar horário', action: 'agendar', text: '', quickReplyId: null, options: [] },
  { label: 'Serviços e valores', action: 'precos', text: '', quickReplyId: null, options: [] },
  {
    label: 'Endereço',
    action: 'texto',
    text: 'Rua Halfeld 525 loja 116 - Galeria Comercial Solar (próximo a Mega Vale do calçadão) 📍',
    quickReplyId: null,
    options: [],
  },
  { label: 'Falar com uma atendente', action: 'atendente', text: '', quickReplyId: null, options: [] },
];

/** Tipo de atendimento: menu em números ou conversa guiada (pergunta uma coisa de cada vez). */
export const BOT_MODES = ['menu', 'guiada'] as const;
export type BotMode = (typeof BOT_MODES)[number];
export const BOT_MODE_LABELS: Record<BotMode, string> = { menu: 'Menu em números', guiada: 'Conversa guiada' };

const text = (max: number, value: string) => z.string().trim().min(2).max(max).default(value);

/** Textos e ajustes da conversa guiada. #primeiroNome = nome que a cliente deu; #minutos = tempo de espera. */
export const guidedSettingsSchema = z.object({
  greeting: text(1000, 'Olá! Tudo bem? 💖 Aqui é da Browtique | Sobrancelhas & Estética, estamos aqui pra te atender ✨'),
  askName: text(500, 'Pra começar, como posso te chamar?'),
  askNameAgain: text(500, 'Que bom! 😊 E qual é o seu nome?'),
  askService: text(500, 'Prazer, #primeiroNome! 💖 Qual procedimento você procura?'),
  askReturning: text(500, 'Você já é nossa cliente ou vai ser sua primeira vez com a gente?'),
  askPeriod: text(500, 'Qual dia e período ficam melhor pra você? (ex.: sábado de manhã, ou "qualquer dia")'),
  slotsIntro: text(500, 'Tenho estes horários livres pra você:'),
  waitText: text(500, 'Já chamei uma das meninas, #primeiroNome! Ela te responde em até #minutos minutos 💖'),
  stillWaitingText: text(500, 'Só mais um instantinho, #primeiroNome! Ela já vai falar com você 💖'),
  /** Se ninguém da equipe responder nesse tempo, o robô manda o "só mais um instantinho" e avisa de novo. */
  waitMinutes: z.number().int().min(2).max(120).default(10),
  /** IA (Gemini) ajuda a entender frases livres. Recebe só a última mensagem, sem telefone; assunto de saúde nunca vai. */
  useAi: z.boolean().default(true),
});
export type GuidedSettings = z.infer<typeof guidedSettingsSchema>;

export const chatbotSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  mode: z.enum(BOT_MODES).default('menu'),
  guided: guidedSettingsSchema.default(guidedSettingsSchema.parse({})),
  /** Quando começa a atender: conversa nova e/ou fora do expediente do studio. */
  onFirstMessage: z.boolean().default(true),
  onOutsideHours: z.boolean().default(true),
  /** Fica quieto se alguém da equipe respondeu nas últimas X horas. */
  quietHours: z.number().int().min(0).max(72).default(4),
  /** Conversa parada há mais que isso (dias) conta como nova: a cliente antiga que volta pelo anúncio é atendida. 0 = não conta. */
  idleDays: z.number().int().min(0).max(365).default(30),
  /** Números de teste: o robô sempre atende (qualquer horário) e "recomeçar" volta a conversa do zero. */
  testPhones: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\d\s()+-]{10,20}$/, 'Número de teste inválido (use DDD + número).'),
    )
    .max(10)
    .default([]),
  welcomeText: z
    .string()
    .trim()
    .min(2)
    .max(1000)
    .default('Olá, #primeiroNome! 💖 Bem-vinda à Browtique | Sobrancelhas & Estética. Como posso te ajudar?'),
  outsideHoursText: z
    .string()
    .trim()
    .min(2)
    .max(1000)
    .default('Olá, #primeiroNome! 💖 No momento estamos fora do horário de atendimento, mas eu posso te ajudar por aqui:'),
  options: z.array(botOptionSchema).min(1).max(9).default(DEFAULT_BOT_OPTIONS),
  keywords: z.array(botKeywordSchema).max(50).default([]),
  notUnderstoodText: z.string().trim().min(2).max(500).default('Não entendi 🙈 Responda só com o número da opção (ou "menu" para ver de novo).'),
  handoffText: z
    .string()
    .trim()
    .min(2)
    .max(500)
    .default('Certo! Já chamei uma das meninas, ela te responde em instantes 💖'),
  bookedText: z
    .string()
    .trim()
    .min(2)
    .max(1000)
    .default('Prontinho, #primeiroNome! ✅ Seu horário de #servico ficou para #dia (#dataExtenso) às #hora com a #profissional. Até lá! 💖'),
});
export type ChatbotSettings = z.infer<typeof chatbotSettingsSchema>;
export const DEFAULT_CHATBOT_SETTINGS: ChatbotSettings = chatbotSettingsSchema.parse({});

/** Em que passo o robô está naquela conversa. */
export const BOT_STATES = [
  'menu',
  'servico',
  'horario',
  'nome',
  'nascimento',
  'atendente',
  'fim',
  // Conversa guiada
  'g_nome',
  'g_servico',
  'g_cliente',
  'g_periodo',
  'g_horario',
] as const;
export type BotState = (typeof BOT_STATES)[number];

export const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "1", "1.", "opção 1", "1️⃣" → 1. Null se não for uma escolha por número. */
export function pickNumber(text: string): number | null {
  const t = text.replace(/️|⃣/g, '').trim();
  const m = /^(?:op[cç][aã]o\s*)?(\d{1,2})\s*[.)!]?$/i.exec(t);
  return m ? Number(m[1]) : null;
}

/** "menu", "voltar", "início" → mostra o menu de novo. */
/** "menu", "início" → volta ao começo. */
export const wantsMenu = (text: string) => /^(menu|inicio|comecar|recomecar)$/.test(plain(text));
/** "recomeçar" / "reiniciar": no número de teste, volta a conversa com o robô do zero. */
export const wantsRestart = (text: string) => /^(recomecar|reiniciar|reset)$/.test(plain(text));

/** O telefone é um dos números de teste? Compara DDD + os 8 últimos dígitos (com ou sem 55 e o 9 da frente). */
export function isTestPhone(phone: string, testPhones: string[]): boolean {
  const d = phone.replace(/\D/g, '');
  return testPhones.some((t) => {
    let digits = t.replace(/\D/g, '');
    if (digits.length >= 12 && digits.startsWith('55')) digits = digits.slice(2);
    if (digits.length < 10) return false;
    const ddd = digits.slice(0, 2);
    const local = d.startsWith('55') ? d.slice(2) : d;
    return local.startsWith(ddd) && d.slice(-8) === digits.slice(-8);
  });
}

/** "voltar" ou "0" → sobe um nível (no submenu). */
export const wantsBack = (text: string) => /^(voltar|0)$/.test(plain(text));

/** Palavra-chave encontrada no texto (palavra inteira, sem acento e sem diferenciar maiúsculas). */
export function matchKeyword<T extends { words: string[] }>(text: string, keywords: T[]): T | null {
  const t = ` ${plain(text)} `;
  return keywords.find((k) => k.words.some((w) => plain(w) && t.includes(` ${plain(w)} `))) ?? null;
}

/** Menu numerado: "1. Agendar horário\n2. Valores…". */
export function menuText(options: { label: string }[]): string {
  return options.map((o, i) => `*${i + 1}.* ${o.label}`).join('\n');
}

/** "15/03/1990" ou "15031990" → "1990-03-15" (ou null se não for uma data válida). */
export function parseBirthDate(text: string): string | null {
  const digits = text.replace(/\D/g, '');
  const m = /^(\d{2})(\d{2})(\d{4})$/.exec(digits);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo}-${d}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  const year = Number(y);
  if (year < 1900 || year > new Date().getUTCFullYear()) return null;
  return iso;
}

export interface BotSessionView {
  conversationId: string;
  state: BotState;
  updatedAt: string;
}
