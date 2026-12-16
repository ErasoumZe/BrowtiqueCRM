import { fillTemplate } from './automations';
import { menuText, pickNumber, plain, type ChatbotSettings } from './chatbot';
import { addDays, weekdayOf } from './schedule';

/**
 * Conversa guiada do robô: saudação → nome → serviço → já é cliente? → dia e período → horários.
 * Tudo por regras (grátis e sem mandar dados para fora). A IA, quando ligada, só dá "dicas" (hints)
 * do que entendeu de uma frase livre; quem decide o próximo passo é sempre esta função.
 */

export type GuidedState = 'g_nome' | 'g_servico' | 'g_cliente' | 'g_periodo';
export const GUIDED_STATES: GuidedState[] = ['g_nome', 'g_servico', 'g_cliente', 'g_periodo'];
export type DayPeriod = 'manha' | 'tarde' | 'noite';
export const PERIOD_LABELS: Record<DayPeriod, string> = { manha: 'manhã', tarde: 'tarde', noite: 'noite' };
const WEEKDAYS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export interface DayPreference {
  weekday?: number;
  date?: string;
  period?: DayPeriod;
  /** "Qualquer dia", "o quanto antes". */
  any?: boolean;
}

export interface GuidedData {
  name?: string;
  serviceId?: string;
  returning?: boolean;
  pref?: DayPreference;
}

/** O que a IA entendeu da mensagem (só preenche o que as regras não conseguiram). */
export interface AiHints {
  name?: string | null;
  serviceName?: string | null;
  returning?: boolean | null;
  weekday?: number | null;
  date?: string | null;
  period?: DayPeriod | null;
  anyDay?: boolean | null;
  wantsHuman?: boolean | null;
}

export interface GuidedService {
  id: string;
  name: string;
}

export type GuidedResult =
  | { kind: 'ask'; say: string[]; state: GuidedState; data: GuidedData; misses: number }
  /** Já tem tudo: o servidor busca os horários livres que combinam com a preferência. */
  | { kind: 'slots'; say: string[]; data: GuidedData }
  | { kind: 'handoff'; say: string[]; reason: string; data: GuidedData };

// ---------------- Entender a mensagem ----------------

/** Palavras que não são nome (cumprimentos, respostas curtas, assuntos do studio). */
const NOT_NAME = new Set(
  `oi oii oiii oie ola opa eai hey hello alo bom boa dia tarde noite tudo bem td tb tbm tambem e voce vc voces sim nao ok okay blz beleza
  obrigada obrigado grata grato gratidao certo claro pode quero queria gostaria saber informacao informacoes info valor valores preco precos
  quanto custa agendar marcar agenda horario horarios ja sou cliente aqui eu meu minha nome me chamo chama a o as os de da do das dos para pra pro
  com sobre fazer sobrancelha sobrancelhas henna design micro microblading cilios depilacao buco lash lamination brow tintura
  epilacao estetica procedimento servico servicos ver anuncio instagram insta face facebook vi vim por favor fav pf moca menina bjs beijos kkk kkkk rs`.split(
    /\s+/,
  ),
);
/** Cumprimentos que podem vir antes ou depois do nome ("oi, Ana", "Ana, tudo bem e vc?"). */
const EDGE = new Set('oi oii oiii oie ola opa eai hey bom boa dia tarde noite tudo bem td tb tbm tambem e voce vc sim obrigada obrigado'.split(' '));
const NAME_MARKERS = [
  ['meu', 'nome', 'e'],
  ['me', 'chamo'],
  ['pode', 'me', 'chamar', 'de'],
  ['aqui', 'e', 'a'],
  ['aqui', 'e', 'o'],
  ['eu', 'sou', 'a'],
  ['eu', 'sou', 'o'],
  ['sou', 'a'],
  ['sou', 'o'],
  ['nome', 'e'],
  ['e', 'a'],
];

const capitalize = (w: string) => w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1).toLocaleLowerCase('pt-BR');

/**
 * Nome que a cliente deu, ou null se a mensagem não parece um nome ("tudo bem", "quero saber o valor"…).
 * Aceita só o primeiro nome. Devolve até 3 palavras, com a primeira letra maiúscula.
 */
export function extractName(text: string, opts: { requireMarker?: boolean } = {}): string | null {
  if (/\d|@|https?:/i.test(text) || text.length > 80) return null;
  // Cada pedaço entre vírgulas/pontos é avaliado sozinho: "Ana, tudo bem?" → "Ana".
  const segments = text
    .split(/[,.!;?\n]+/)
    .map((seg) =>
      seg
        .replace(/[^\p{L}\s'-]/gu, ' ')
        .split(/\s+/)
        .filter(Boolean),
    )
    .filter((w) => w.length > 0);
  const tryWords = (words: string[]): string | null | undefined => {
    const flat = words.map((w) => plain(w));
    let start = 0;
    let end = flat.length;
    while (start < end && EDGE.has(flat[start]!)) start++;
    while (end > start && EDGE.has(flat[end - 1]!)) end--;
    if (start === end) return undefined; // só cumprimento ("tudo bem"): não decide nada
    const name = words.slice(start, end);
    const nameFlat = flat.slice(start, end);
    if (name.length > 3 || nameFlat.some((w) => NOT_NAME.has(w) || w.length < 2 || w.length > 20)) return null;
    return name.map(capitalize).join(' ');
  };
  // "meu nome é Ana", "me chamo Ana", "sou a Ana"… (o nome vai até a próxima vírgula)
  for (const words of segments) {
    const flat = words.map((w) => plain(w));
    for (const marker of NAME_MARKERS) {
      const at = flat.findIndex((_, i) => marker.every((m, j) => flat[i + j] === m));
      if (at >= 0) {
        const after = words.slice(at + marker.length);
        const stop = after.findIndex((w) => NOT_NAME.has(plain(w)) || EDGE.has(plain(w)));
        const found = tryWords(stop >= 0 ? after.slice(0, stop) : after);
        if (found) return found;
      }
    }
  }
  if (opts.requireMarker) return null;
  // Sem "me chamo": o primeiro pedaço que não é só cumprimento precisa ser o nome.
  for (const words of segments) {
    const found = tryWords(words);
    if (found === undefined) continue;
    return found;
  }
  return null;
}

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'a', 'o', 'em', 'para', 'sem']);

/** Serviço citado na mensagem (pelo número da lista ou pelas palavras do nome). Null se não der para saber. */
export function matchService(text: string, services: GuidedService[]): GuidedService | null {
  const n = pickNumber(text);
  if (n) return services[n - 1] ?? null;
  const words = plain(text).split(' ');
  const has = (token: string) => words.some((w) => w === token || (token.length >= 4 && w.length >= 4 && (w.startsWith(token) || token.startsWith(w))));
  let best: GuidedService | null = null;
  let bestScore = 0;
  let tie = false;
  for (const s of services) {
    const tokens = plain(s.name)
      .split(' ')
      .filter((t) => t.length >= 3 && !STOP.has(t));
    const score = tokens.filter(has).length / Math.max(1, tokens.length) + tokens.filter(has).length;
    if (tokens.filter(has).length === 0) continue;
    if (score > bestScore) {
      best = s;
      bestScore = score;
      tie = false;
    } else if (score === bestScore) tie = true;
  }
  return tie ? null : best;
}

/** "Já sou cliente" → true; "primeira vez" → false; null se não respondeu. */
export function parseReturning(text: string): boolean | null {
  const t = plain(text);
  const n = pickNumber(text);
  if (n === 1) return true;
  if (n === 2) return false;
  if (/\b(primeira|nunca|nova|novata|ainda nao|nao sou)\b/.test(t)) return false;
  if (/\b(ja sou|sou cliente|ja fui|ja fiz|ja vim|sou sim|sim|ja)\b/.test(t)) return true;
  if (/^nao\b/.test(t)) return false;
  return null;
}

/** Dia e período desejados ("sábado de manhã", "amanhã à tarde", "20/12", "qualquer dia"). Null se não disse. */
export function parsePreference(text: string, today: string): DayPreference | null {
  const t = plain(text);
  const pref: DayPreference = {};
  if (/\b(qualquer|tanto faz|sem preferencia|o quanto antes|mais cedo possivel|mais rapido|primeiro horario|qlq|qq)\b/.test(t)) pref.any = true;
  if (/\bhoje\b/.test(t)) pref.date = today;
  else if (/\bamanha\b/.test(t)) pref.date = addDays(today, 1);
  else if (/\bdepois de amanha\b/.test(t)) pref.date = addDays(today, 2);
  const dm = /\b(\d{1,2})\s*\/\s*(\d{1,2})\b/.exec(text);
  if (dm) {
    const [y] = today.split('-');
    let date = `${y}-${dm[2]!.padStart(2, '0')}-${dm[1]!.padStart(2, '0')}`;
    if (date < today) date = `${Number(y) + 1}-${dm[2]!.padStart(2, '0')}-${dm[1]!.padStart(2, '0')}`;
    if (!Number.isNaN(new Date(`${date}T12:00:00Z`).getTime())) pref.date = date;
  }
  const wd = WEEKDAYS.findIndex((d) => new RegExp(`\\b${d}`).test(t));
  if (wd >= 0 && !pref.date) pref.weekday = wd;
  if (/\b(manha\w*|cedo|cedinho)\b/.test(t.replace(/\bamanha\b/g, ''))) pref.period = 'manha';
  else if (/\b(tarde\w*|depois do almoco|apos o almoco)\b/.test(t)) pref.period = 'tarde';
  else if (/\b(noite\w*|noitinha|final do dia|fim do dia|depois do trabalho|depois das 18)\b/.test(t)) pref.period = 'noite';
  return Object.keys(pref).length ? pref : null;
}

/** Pediu para falar com uma pessoa. */
export const wantsHuman = (text: string) =>
  /\b(atendente|humano|humana|pessoa|alguem|falar com (a|uma|o) (moca|menina|loren|equipe|recepcao)|falar com voces)\b/.test(plain(text));

/**
 * Assunto de saúde (dado sensível pela LGPD): alergia, gravidez, remédios, doenças…
 * Quando aparece, a mensagem nunca vai para a IA e a conversa passa para a equipe.
 */
export const mentionsHealth = (text: string) =>
  /\b(alergi\w*|alergic\w*|gravid\w*|gestant\w*|gestacao|amament\w*|remedio\w*|medicament\w*|medicacao|doenca\w*|doente|tratamento|cancer|quimio\w*|radioterapia|diabet\w*|hipertens\w*|pressao alta|roacutan\w*|isotretinoina|anticoagulante\w*|cirurgia\w*|operad[ao]|dermatite|psoriase|lupus|hepatite|hiv|epilep\w*|convuls\w*|marcapasso|queloide|sangramento|infeccao|ferida)\b/.test(
    plain(text),
  );

/** O que vai para a IA: sem telefones, números longos, e-mails ou links, e no máximo 400 caracteres. */
export function maskForAi(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/\S+@\S+\.\S+/g, '[e-mail]')
    .replace(/\(?\d[\d\s().-]{5,}\d/g, '[número]')
    .slice(0, 400);
}

/** O horário combina com a preferência? */
export function slotMatches(slot: { date: string; start: string }, pref: DayPreference | undefined): boolean {
  if (!pref || pref.any) return !pref?.period || periodOf(slot.start) === pref.period;
  if (pref.date && slot.date !== pref.date) return false;
  if (pref.weekday !== undefined && weekdayOf(slot.date) !== pref.weekday) return false;
  if (pref.period && periodOf(slot.start) !== pref.period) return false;
  return true;
}
const periodOf = (time: string): DayPeriod => (time < '12:00' ? 'manha' : time < '18:00' ? 'tarde' : 'noite');

export function describePreference(pref: DayPreference | undefined): string {
  if (!pref || (pref.any && !pref.period)) return 'qualquer dia';
  const parts: string[] = [];
  if (pref.date) parts.push(pref.date.split('-').reverse().slice(0, 2).join('/'));
  else if (pref.weekday !== undefined) parts.push(WEEKDAY_NAMES[pref.weekday]!);
  else if (pref.any) parts.push('qualquer dia');
  if (pref.period) parts.push(`de ${PERIOD_LABELS[pref.period]}`);
  return parts.join(' ');
}

// ---------------- Próximo passo ----------------

export interface GuidedInput {
  settings: ChatbotSettings;
  /** Etapa atual (null = primeira mensagem). */
  state: GuidedState | null;
  data: GuidedData;
  misses: number;
  text: string;
  services: GuidedService[];
  /** Nome do cadastro, se o número já é de uma cliente (pula nome e "já é cliente"). */
  clientName?: string | null;
  today: string;
  hints?: AiHints | null;
}

const firstName = (name?: string) => (name ?? '').split(' ')[0] ?? '';

/** Resumo para a atendente que vai assumir. */
export function guidedSummary(data: GuidedData, services: GuidedService[]): string {
  const parts = [
    `nome: ${data.name ?? '?'}`,
    `serviço: ${services.find((s) => s.id === data.serviceId)?.name ?? '?'}`,
    data.returning === undefined ? null : data.returning ? 'já é cliente' : 'primeira vez',
    data.pref ? `prefere ${describePreference(data.pref)}` : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

/** Pergunta da etapa (com a lista de serviços ou as opções numeradas, quando houver). */
export function guidedQuestion(settings: ChatbotSettings, state: GuidedState, data: GuidedData, services: GuidedService[], again = false): string {
  const g = settings.guided;
  const fill = (t: string) => fillTemplate(t, { primeiroNome: firstName(data.name), nome: data.name ?? '' });
  const sorry = again ? 'Não entendi muito bem 🙈 ' : '';
  switch (state) {
    case 'g_nome':
      return fill(again ? g.askNameAgain : g.askName);
    case 'g_servico':
      return `${sorry}${fill(g.askService)}${services.length ? `\n\n${menuText(services.map((s) => ({ label: s.name })))}` : ''}`;
    case 'g_cliente':
      return `${sorry}${fill(g.askReturning)}\n\n*1.* Já sou cliente\n*2.* Primeira vez`;
    case 'g_periodo':
      return `${sorry}${fill(g.askPeriod)}`;
  }
}

/** Próxima etapa que falta (ou null quando já dá para buscar horários). */
function nextMissing(data: GuidedData, services: GuidedService[]): GuidedState | null {
  if (!data.name) return 'g_nome';
  if (!data.serviceId && services.length) return 'g_servico';
  if (data.returning === undefined) return 'g_cliente';
  if (!data.pref) return 'g_periodo';
  return null;
}

/** Junta o que as regras e a IA entenderam (as regras têm prioridade). */
function absorb(data: GuidedData, input: GuidedInput, current: GuidedState | null): GuidedData {
  const { text, services, today, hints } = input;
  const next = { ...data };
  if (!next.name && (current === 'g_nome' || current === null)) {
    const name = extractName(text, { requireMarker: current !== 'g_nome' });
    const hinted = hints?.name ? extractName(hints.name) : null;
    if (name ?? hinted) next.name = (name ?? hinted)!;
  }
  if (!next.serviceId) {
    // Fora da etapa do serviço, só pelas palavras (o "1" da etapa do cliente não é serviço).
    const byText = current === 'g_servico' ? matchService(text, services) : pickNumber(text) ? null : matchService(text, services);
    const byHint = hints?.serviceName ? matchService(hints.serviceName, services) : null;
    if (byText ?? byHint) next.serviceId = (byText ?? byHint)!.id;
  }
  if (next.returning === undefined && current === 'g_cliente') {
    const r = parseReturning(text) ?? hints?.returning ?? null;
    if (r !== null) next.returning = r;
  }
  if (!next.pref && (current === 'g_periodo' || current === 'g_servico' || current === 'g_cliente' || current === null)) {
    const p = parsePreference(text, today);
    const fromHints: DayPreference = {};
    if (hints?.date) fromHints.date = hints.date;
    else if (hints?.weekday !== undefined && hints?.weekday !== null) fromHints.weekday = hints.weekday;
    if (hints?.period) fromHints.period = hints.period;
    if (hints?.anyDay) fromHints.any = true;
    const pref = p ?? (Object.keys(fromHints).length ? fromHints : null);
    // Fora da etapa, "manhã" sozinho não basta (pode ser outra coisa); com dia, guarda.
    if (pref && (current === 'g_periodo' || pref.date || pref.weekday !== undefined)) next.pref = pref;
  }
  return next;
}

export function guidedStep(input: GuidedInput): GuidedResult {
  const { settings, state, text, services } = input;
  const g = settings.guided;
  let data = { ...input.data };
  if (input.clientName) {
    data.name ??= firstName(input.clientName);
    data.returning ??= true;
  }

  const handoff = (reason: string, extra: string[] = []): GuidedResult => ({
    kind: 'handoff',
    say: [...extra, fillTemplate(g.waitText, { primeiroNome: firstName(data.name), nome: data.name ?? '', minutos: String(g.waitMinutes) })],
    reason: `${reason} (${guidedSummary(data, services)})`,
    data,
  });

  if (mentionsHealth(text)) return handoff('Falou de saúde (alergia, gravidez, remédio…). Responda por aqui.');
  if (wantsHuman(text) || input.hints?.wantsHuman) return handoff('Pediu para falar com uma atendente.');

  const say: string[] = [];
  if (state === null) say.push(g.greeting);
  data = absorb(data, input, state);

  const next = nextMissing(data, services);
  const stuck = state !== null && next === state;
  if (stuck) {
    const misses = input.misses + 1;
    if (misses >= 2) return handoff('O robô não entendeu a cliente.');
    return { kind: 'ask', say: [guidedQuestion(settings, state, data, services, true)], state, data, misses };
  }
  if (next === null) return { kind: 'slots', say, data };
  say.push(guidedQuestion(settings, next, data, services));
  return { kind: 'ask', say, state: next, data, misses: 0 };
}
