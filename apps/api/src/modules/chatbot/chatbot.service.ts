import {
  appointmentVars,
  chatbotSettingsSchema,
  confirmationAnswer,
  DEFAULT_CHATBOT_SETTINGS,
  describePreference,
  GUIDED_STATES,
  guidedQuestion,
  guidedStep,
  mentionsHealth,
  parsePreference,
  slotMatches,
  wantsHuman,
  type GuidedData,
  type GuidedState,
  fillTemplate,
  formatCents,
  isOptIn,
  isOptOut,
  isTestPhone,
  wantsRestart,
  matchKeyword,
  menuText,
  optionsAt,
  parseBirthDate,
  pickNumber,
  toMinutes,
  utcToSp,
  wantsBack,
  wantsMenu,
  weekdayOf,
  type BotState,
  type ChatbotSettings,
} from '@browtique/shared';
import { notify } from '../notifications/notifications.service';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { answerFromKnowledge } from '../ai/ai.service';
import { aiHints, aiShortAnswer } from './chatbot.ai';
import { writeAudit } from '../audit/audit.repo';
import { getHours, listServices } from '../catalog/catalog.repo';
import { bookAppointment, freeSlots, type FreeSlot } from '../schedule/schedule.service';
import type { InboundText } from '../whatsapp/hooks';
import { sendQuickReply } from '../whatsapp/quick-replies';
import { setAttention } from '../whatsapp/whatsapp.repo';
import { sendMessage } from '../whatsapp/whatsapp.service';

const SETTINGS_KEY = 'chatbot';
/** Conversa com o robô parada há mais que isso recomeça do zero. */
const SESSION_TTL_HOURS = 12;

export async function getBotSettings(db: Db): Promise<ChatbotSettings> {
  const { rows } = await db.query<{ value: unknown }>('SELECT value FROM settings WHERE key = $1', [SETTINGS_KEY]);
  if (!rows[0]) return DEFAULT_CHATBOT_SETTINGS;
  const parsed = chatbotSettingsSchema.safeParse(rows[0].value);
  return parsed.success ? parsed.data : DEFAULT_CHATBOT_SETTINGS;
}

export async function saveBotSettings(db: Db, actorId: string, input: ChatbotSettings): Promise<ChatbotSettings> {
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(input), actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'chatbot.settings_updated', details: { enabled: input.enabled } });
  return input;
}

interface SessionData {
  /** Em qual submenu a cliente está (índices escolhidos até ali). */
  path?: number[];
  serviceIds?: string[];
  serviceId?: string;
  slots?: FreeSlot[];
  slot?: FreeSlot;
  name?: string;
  birthDate?: string;
  /** Conversa guiada: o que a cliente já contou (nome, serviço, se já é cliente, dia/período). */
  guided?: GuidedData;
  /** Quando o robô passou para a atendente (para o lembrete "só mais um instantinho"). */
  waitingSince?: string;
  reminded?: boolean;
}
interface Session {
  state: BotState;
  data: SessionData;
  misses: number;
  updated_at: Date;
}

async function loadSession(db: Db, conversationId: string): Promise<Session | null> {
  const { rows } = await db.query<Session>('SELECT state, data, misses, updated_at FROM bot_sessions WHERE conversation_id = $1', [conversationId]);
  return rows[0] ?? null;
}

async function saveSession(db: Db, conversationId: string, state: BotState, data: SessionData = {}, misses = 0) {
  await db.query(
    `INSERT INTO bot_sessions (conversation_id, state, data, misses) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (conversation_id) DO UPDATE SET state = EXCLUDED.state, data = EXCLUDED.data, misses = EXCLUDED.misses, updated_at = now(),
       started_at = CASE WHEN bot_sessions.state IN ('atendente', 'fim') THEN now() ELSE bot_sessions.started_at END`,
    [conversationId, state, JSON.stringify(data), misses],
  );
}

/** Encerra o robô na conversa (quando alguém da equipe assume, por exemplo). */
export async function stopBot(db: Db, conversationId: string) {
  await db.query(`UPDATE bot_sessions SET state = 'fim', updated_at = now() WHERE conversation_id = $1 AND state NOT IN ('fim', 'atendente')`, [
    conversationId,
  ]);
}

/** Conversas em que o robô está atendendo agora (para o filtro da caixa de entrada). */
export async function activeBotConversations(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ conversation_id: string }>(
    `SELECT conversation_id FROM bot_sessions WHERE state NOT IN ('atendente', 'fim') AND updated_at > now() - make_interval(hours => $1)`,
    [SESSION_TTL_HOURS],
  );
  return rows.map((r) => r.conversation_id);
}

/**
 * O robô pode puxar a conversa? Número de teste: sempre. Senão: fora do horário (se ligado), ou conversa nova
 * (primeira mensagem dela) ou parada há mais de `idleDays` dias. Devolve 'fora' quando o motivo é o horário.
 */
async function canStart(db: Db, settings: ChatbotSettings, conversationId: string, now: Date, isTest: boolean): Promise<false | 'fora' | 'nova'> {
  if (isTest) return 'nova';
  if (settings.onOutsideHours && (await studioClosed(db, now))) return 'fora';
  if (!settings.onFirstMessage) return false;
  const { rows } = await db.query<{ n: number; previous: Date | null }>(
    `SELECT (SELECT count(*)::int FROM messages WHERE conversation_id = $1 AND direction = 'in') AS n,
            (SELECT created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC OFFSET 1 LIMIT 1) AS previous`,
    [conversationId],
  );
  const { n = 0, previous = null } = rows[0] ?? {};
  if (n <= 1) return 'nova';
  if (settings.idleDays > 0 && previous && now.getTime() - new Date(previous).getTime() > settings.idleDays * 86_400_000) return 'nova';
  return false;
}

/** O studio está fechado agora? (sem expediente hoje ou fora do horário) */
async function studioClosed(db: Db, now: Date): Promise<boolean> {
  const sp = utcToSp(now);
  const hours = await getHours(db);
  const today = hours.studio.find((h) => h.weekday === weekdayOf(sp.date));
  const minute = toMinutes(sp.time);
  return !today || minute < toMinutes(today.start) || minute >= toMinutes(today.end);
}

async function clientByPhone(db: Db, phone: string) {
  const { rows } = await db.query<{ id: string; name: string }>('SELECT id, name FROM clients WHERE phone = $1 AND anonymized_at IS NULL', [phone]);
  return rows[0] ?? null;
}

const SLOT_DAY = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });
const slotLabel = (s: FreeSlot) => {
  const day = SLOT_DAY.format(new Date(`${s.date}T12:00:00Z`)).replace('.', '');
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} às ${s.start} com a ${s.professionalName.split(' ')[0]}`;
};

/**
 * Recebe cada mensagem de texto da cliente e decide se o robô responde.
 * `now` só muda nos testes.
 */
export async function handleBotInbound(ctx: Ctx, message: InboundText, now = new Date()): Promise<void> {
  const { db } = ctx;
  const settings = await getBotSettings(db);
  if (!settings.enabled) return;
  // "SAIR" / "VOLTAR A RECEBER" são das campanhas.
  if (isOptOut(message.text) || isOptIn(message.text)) return;

  const { rows: convRows } = await db.query<{ contact_name: string | null; status: string; assigned_user_id: string | null }>(
    'SELECT contact_name, status, assigned_user_id FROM conversations WHERE id = $1',
    [message.conversationId],
  );
  const conversation = convRows[0];
  if (!conversation) return;

  // Resposta à confirmação/lembrete ("1", "sim"…) é das automações, não do robô.
  if (confirmationAnswer(message.text)) {
    const { rows } = await db.query(
      `SELECT 1 FROM automation_queue WHERE kind = 'confirmacao' AND status = 'enviada' AND phone = $1 AND sent_at > $2::timestamptz - interval '3 days' LIMIT 1`,
      [message.phone, now.toISOString()],
    );
    if (rows.length) return;
  }

  // Número de teste: "recomeçar" apaga a conversa com o robô e começa de novo.
  const isTest = isTestPhone(message.phone, settings.testPhones);
  if (isTest && wantsRestart(message.text)) await db.query('DELETE FROM bot_sessions WHERE conversation_id = $1', [message.conversationId]);

  // Alguém da equipe respondeu há pouco? O robô fica quieto (no número de teste, não).
  if (settings.quietHours > 0 && !isTest) {
    const { rows } = await db.query(
      `SELECT 1 FROM messages WHERE conversation_id = $1 AND direction = 'out' AND (sent_by IS NOT NULL OR via_phone)
         AND created_at > $2::timestamptz - make_interval(hours => $3) LIMIT 1`,
      [message.conversationId, now.toISOString(), settings.quietHours],
    );
    if (rows.length) return;
  }

  const client = await clientByPhone(db, message.phone);
  const firstName = (client?.name ?? conversation.contact_name ?? '').split(' ')[0] ?? '';
  const say = (text: string) => sendMessage(ctx, null, message.conversationId, fillTemplate(text, { primeiroNome: firstName, nome: client?.name ?? '' }));

  let session = await loadSession(db, message.conversationId);
  const expired = session && now.getTime() - new Date(session.updated_at).getTime() > SESSION_TTL_HOURS * 3_600_000;
  if (session && (expired || session.state === 'fim')) session = null;
  if (session?.state === 'atendente') {
    // Já pediu atendente: o robô não volta sozinho até passar o tempo da sessão.
    return;
  }
  if (settings.mode === 'guiada') return handleGuided(ctx, message, settings, session, client, conversation, now, isTest);

  const showMenu = async (intro: string | null, path: number[] = []) => {
    const list = optionsAt(settings.options, path);
    const back = path.length ? '\n*0.* Voltar' : '';
    await say(`${intro ? `${intro}\n\n` : ''}${menuText(list)}${back}`);
    await saveSession(db, message.conversationId, 'menu', { path });
  };
  const handoff = async (reason: string) => {
    await say(settings.handoffText);
    await setAttention(db, message.conversationId, reason);
    await saveSession(db, message.conversationId, 'atendente');
    ctx.events.emit({ type: 'conversation', conversationId: message.conversationId });
    await notifyHandoff(db, message.conversationId, conversation?.contact_name ?? message.phone, reason);
  };
  const notUnderstood = async () => {
    // IA ligada para responder sozinha: tenta com a base de conhecimento antes de desistir.
    const answer = await answerFromKnowledge(ctx, message.conversationId);
    if (answer) {
      await say(`${answer}\n\n_Responda "menu" para ver as opções._`);
      return saveSession(db, message.conversationId, session!.state, session!.data, 0);
    }
    const misses = (session?.misses ?? 0) + 1;
    if (misses >= 2) return handoff('O robô não entendeu a cliente. Responda por aqui.');
    await say(settings.notUnderstoodText);
    await saveSession(db, message.conversationId, session!.state, session!.data, misses);
  };

  // ---------- Sem conversa com o robô: palavra-chave ou gatilho de início ----------
  if (!session) {
    const keyword = matchKeyword(message.text, settings.keywords);
    if (keyword) {
      if (keyword.quickReplyId) await sendQuickReply(ctx, null, message.conversationId, keyword.quickReplyId);
      else await say(keyword.text);
      return;
    }
    // Alguém da equipe já está cuidando desta conversa: o robô não puxa assunto.
    if (conversation.assigned_user_id && !isTest) return;
    const start = await canStart(db, settings, message.conversationId, now, isTest);
    if (!start) return;
    return showMenu(start === 'fora' ? settings.outsideHoursText : settings.welcomeText);
  }

  // ---------- Conversa em andamento ----------
  if (wantsMenu(message.text)) return showMenu(null);
  const path = session.data.path ?? [];
  if (wantsBack(message.text)) return showMenu(null, session.state === 'menu' ? path.slice(0, -1) : path);
  const number = pickNumber(message.text);

  switch (session.state) {
    case 'menu': {
      const option = number ? optionsAt(settings.options, path)[number - 1] : undefined;
      if (option?.action === 'submenu') return showMenu(option.text || option.label, [...path, number! - 1]);
      if (!option) {
        const keyword = matchKeyword(message.text, settings.keywords);
        if (keyword) {
          if (keyword.quickReplyId) await sendQuickReply(ctx, null, message.conversationId, keyword.quickReplyId);
          else await say(keyword.text);
          return;
        }
        return notUnderstood();
      }
      if (option.action === 'atendente') return handoff('Pediu para falar com uma atendente.');
      if (option.action === 'texto') {
        if (option.quickReplyId) await sendQuickReply(ctx, null, message.conversationId, option.quickReplyId);
        else await say(option.text);
        await say('Posso ajudar em mais alguma coisa? Responda "menu" para ver as opções 💖');
        return saveSession(db, message.conversationId, 'menu', { path });
      }
      const services = (await listServices(db)).filter((s) => s.active);
      if (option.action === 'precos') {
        await say(
          services.length
            ? `Nossos serviços:\n${services.map((s) => `• ${s.name} – ${(s.priceCents > 0 ? formatCents(s.priceCents) + (s.cardPriceCents && s.cardPriceCents !== s.priceCents ? ` (${formatCents(s.cardPriceCents)} no cartão)` : "") : "valor sob consulta")}`).join('\n')}\n\nResponda "menu" para agendar ou ver outras opções 💖`
            : 'Ainda não temos a lista de valores por aqui. Já chamei uma das meninas 💖',
        );
        if (!services.length) return handoff('Perguntou os valores (não há serviços cadastrados).');
        return saveSession(db, message.conversationId, 'menu', { path });
      }
      // agendar
      if (!services.length) return handoff('Quer agendar (não há serviços cadastrados).');
      await say(`Qual serviço você quer agendar?\n\n${menuText(services.map((s) => ({ label: s.name })))}`);
      return saveSession(db, message.conversationId, 'servico', { serviceIds: services.map((s) => s.id) });
    }

    case 'servico': {
      const serviceId = number ? session.data.serviceIds?.[number - 1] : undefined;
      if (!serviceId) return notUnderstood();
      const slots = await freeSlots(db, serviceId, { now, limit: 3 });
      if (!slots.length) return handoff('Quer agendar, mas o robô não achou horário livre nos próximos 14 dias.');
      const options = [...slots.map(slotLabel), 'Outro dia ou horário (falar com uma atendente)'];
      await say(`Estes são os próximos horários livres:\n\n${menuText(options.map((label) => ({ label })))}`);
      return saveSession(db, message.conversationId, 'horario', { ...session.data, serviceId, slots });
    }

    case 'horario': {
      const slots = session.data.slots ?? [];
      if (number === slots.length + 1) return handoff('Quer agendar em outro dia ou horário.');
      const slot = number ? slots[number - 1] : undefined;
      if (!slot) return notUnderstood();
      const data = { ...session.data, slot };
      if (client) return book(ctx, message, settings, data, client.id, null, null, now);
      if (data.name && data.birthDate) return book(ctx, message, settings, data, null, data.name, data.birthDate, now);
      await say('Para marcar, me diz seu *nome completo*, por favor 😊');
      return saveSession(db, message.conversationId, 'nome', data);
    }

    case 'nome': {
      const name = message.text.trim().replace(/\s+/g, ' ');
      if (name.length < 3 || name.split(' ').length < 2 || /\d/.test(name)) {
        await say('Me manda seu nome e sobrenome, por favor 😊');
        return saveSession(db, message.conversationId, 'nome', session.data, session.misses + 1);
      }
      await say('E sua data de nascimento? (ex.: 15/03/1990)');
      return saveSession(db, message.conversationId, 'nascimento', { ...session.data, name });
    }

    case 'nascimento': {
      const birthDate = parseBirthDate(message.text);
      if (!birthDate) return notUnderstood();
      return book(ctx, message, settings, session.data, null, session.data.name ?? firstName, birthDate, now);
    }
  }
}

/** Marca o horário escolhido (cliente cadastrada ou nova). Se o horário foi tomado, oferece outros. */
async function book(
  ctx: Ctx,
  message: InboundText,
  settings: ChatbotSettings,
  data: SessionData,
  clientId: string | null,
  name: string | null,
  birthDate: string | null,
  now: Date,
) {
  const { db } = ctx;
  const slot = data.slot!;
  try {
    const appt = await bookAppointment(db, null, {
      ...(clientId ? { clientId } : { newClient: { name: name!, phone: message.phone, birthDate: birthDate!, leadSource: 'WhatsApp', colorId: null, referredById: null } }),
      professionalId: slot.professionalId,
      serviceId: data.serviceId!,
      date: slot.date,
      time: slot.start,
    });

    const vars = appointmentVars({
      name: appt.client.name,
      service: appt.service.name,
      priceCents: appt.priceCents,
      professional: appt.professional.name,
      date: appt.date,
      time: appt.start,
      weekday: weekdayOf(appt.date),
      today: utcToSp(now).date,
    });
    await sendMessage(ctx, null, message.conversationId, fillTemplate(settings.bookedText, vars));
    await saveSession(db, message.conversationId, 'fim');
    await writeAudit(db, { actorUserId: null, action: 'chatbot.booked', target: appt.id });
    ctx.events.emit({ type: 'conversation', conversationId: message.conversationId });
  } catch {
    // Alguém marcou antes (ou o horário deixou de valer): oferece os próximos de novo.
    const slots = await freeSlots(db, data.serviceId!, { now, limit: 3 });
    if (!slots.length) {
      await sendMessage(ctx, null, message.conversationId, settings.handoffText);
      await setAttention(db, message.conversationId, 'O robô tentou agendar, mas o horário não estava mais livre.');
      await saveSession(db, message.conversationId, 'atendente');
      ctx.events.emit({ type: 'conversation', conversationId: message.conversationId });
      await notifyHandoff(db, message.conversationId, message.phone, 'O robô tentou agendar, mas o horário não estava mais livre.');
      return;
    }
    const options = [...slots.map(slotLabel), 'Outro dia ou horário (falar com uma atendente)'];
    await sendMessage(
      ctx,
      null,
      message.conversationId,
      `Poxa, esse horário acabou de ser preenchido 🙈 Estes ainda estão livres:\n\n${menuText(options.map((label) => ({ label })))}`,
    );
    await saveSession(db, message.conversationId, settings.mode === 'guiada' ? 'g_horario' : 'horario', { ...data, slots, slot: undefined, name: name ?? undefined });
    // A cliente nova já mandou nome e nascimento: guarda para não perguntar de novo.
    if (!clientId && name && birthDate) {
      await db.query(`UPDATE bot_sessions SET data = data || $2::jsonb WHERE conversation_id = $1`, [
        message.conversationId,
        JSON.stringify({ name, birthDate }),
      ]);
    }
  }
}

/** Robô passou a conversa para a equipe: avisa quem tem o WhatsApp. */
async function notifyHandoff(db: Ctx['db'], conversationId: string, who: string, reason: string): Promise<void> {
  await notify(db, {
    kind: 'robo_atendente',
    title: 'Robô chamou atendente',
    body: `${who}: ${reason}`,
    link: `/whatsapp/${conversationId}`,
    dedupeKey: `robo:${conversationId}:${new Date().toISOString().slice(0, 16)}`,
  }, { screen: 'whatsapp' });
}

// ======================= Conversa guiada =======================

const OTHER_TIME = 'Outro dia ou horário (falar com uma atendente)';
const ASKS_BIRTH = 'Pra finalizar, me diz sua *data de nascimento*? 🎂 (ex.: 15/03/1990) É pra gente lembrar do seu aniversário 💖';

/**
 * Conversa guiada: uma pergunta de cada vez (nome → serviço → já é cliente → dia/período → horários).
 * As regras decidem; a IA (se ligada) só ajuda a entender frases livres. Saúde e "quero falar com alguém"
 * vão direto para a equipe, com aviso de quanto tempo a cliente vai esperar.
 */
async function handleGuided(
  ctx: Ctx,
  message: InboundText,
  settings: ChatbotSettings,
  session: Session | null,
  client: { id: string; name: string } | null,
  conversation: { contact_name: string | null; assigned_user_id: string | null },
  now: Date,
  isTest = false,
): Promise<void> {
  const { db } = ctx;
  const g = settings.guided;
  const services = (await listServices(db)).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }));
  const today = utcToSp(now).date;
  const state = session?.state;
  const inGuided = state !== undefined && (GUIDED_STATES.includes(state as GuidedState) || state === 'g_horario' || state === 'nascimento');
  let data: GuidedData = (inGuided ? session!.data.guided : undefined) ?? {};
  const misses = inGuided ? session!.misses : 0;
  const nameNow = () => (data.name ?? client?.name ?? '').split(' ')[0] ?? '';
  const say = (text: string) => sendMessage(ctx, null, message.conversationId, fillTemplate(text, { primeiroNome: nameNow(), nome: data.name ?? client?.name ?? '' }));
  const save = (st: BotState, extra: Partial<SessionData> = {}, m = 0) => saveSession(db, message.conversationId, st, { guided: data, ...extra }, m);

  const handoff = async (reason: string, lines?: string[]) => {
    for (const line of lines ?? [fillTemplate(g.waitText, { primeiroNome: nameNow(), minutos: String(g.waitMinutes) })]) await say(line);
    await setAttention(db, message.conversationId, reason);
    await save('atendente', { waitingSince: new Date().toISOString() });
    ctx.events.emit({ type: 'conversation', conversationId: message.conversationId });
    await notifyHandoff(db, message.conversationId, data.name ?? conversation.contact_name ?? message.phone, reason);
  };
  const summary = () =>
    [`nome: ${data.name ?? client?.name ?? '?'}`, `serviço: ${services.find((s) => s.id === data.serviceId)?.name ?? '?'}`, data.pref ? `prefere ${describePreference(data.pref)}` : null]
      .filter(Boolean)
      .join(' · ');

  /** Busca horários livres que combinam com a preferência (ou os mais próximos). */
  const offerSlots = async () => {
    const all = await freeSlots(db, data.serviceId!, { now, limit: 400, days: 21 });
    if (!all.length) return handoff(`Quer agendar, mas não há horário livre nos próximos 21 dias. (${summary()})`);
    let picked = all.filter((s) => slotMatches(s, data.pref)).slice(0, 3);
    let intro = g.slotsIntro;
    if (!picked.length) {
      picked = all.slice(0, 3);
      intro = `Pra ${describePreference(data.pref)} não tenho horário livre 🙈 Os mais próximos são:`;
    }
    await say(`${intro}\n\n${menuText([...picked.map(slotLabel), OTHER_TIME].map((label) => ({ label })))}`);
    await save('g_horario', { slots: picked, serviceId: data.serviceId });
  };

  // ---------- Começo: só nos mesmos gatilhos do menu (conversa nova ou fora do horário) ----------
  if (!inGuided) {
    const keyword = matchKeyword(message.text, settings.keywords);
    if (keyword && !session) {
      if (keyword.quickReplyId) await sendQuickReply(ctx, null, message.conversationId, keyword.quickReplyId);
      else await say(keyword.text);
      return;
    }
    if (conversation.assigned_user_id && !isTest) return;
    if (!session && !(await canStart(db, settings, message.conversationId, now, isTest))) return;
  }

  if (mentionsHealth(message.text)) return handoff(`Falou de saúde (alergia, gravidez, remédio…). Responda por aqui. (${summary()})`);
  if (wantsHuman(message.text)) return handoff(`Pediu para falar com uma atendente. (${summary()})`);

  // ---------- Escolha do horário ----------
  if (state === 'g_horario') {
    const slots = session!.data.slots ?? [];
    const n = pickNumber(message.text);
    if (n === slots.length + 1) return handoff(`Quer outro dia ou horário. (${summary()})`);
    const slot = n ? slots[n - 1] : undefined;
    if (slot) {
      const booking = { ...session!.data, serviceId: data.serviceId, slot };
      if (client) return book(ctx, message, settings, booking, client.id, null, null, now);
      await say(ASKS_BIRTH);
      return save('nascimento', { slot, serviceId: data.serviceId, name: data.name });
    }
    const pref = parsePreference(message.text, today);
    if (pref) {
      data = { ...data, pref };
      return offerSlots();
    }
    if (misses + 1 >= 2) return handoff(`O robô não entendeu o horário escolhido. (${summary()})`);
    await say('Me responde com o *número* do horário, por favor 😊 Ou me diz outro dia e período.');
    return save('g_horario', { slots, serviceId: data.serviceId }, misses + 1);
  }

  // ---------- Data de nascimento (cliente nova, para finalizar) ----------
  if (state === 'nascimento') {
    const birthDate = parseBirthDate(message.text);
    if (birthDate) return book(ctx, message, settings, session!.data, null, data.name ?? session!.data.name ?? nameNow(), birthDate, now);
    if (misses + 1 >= 2) return handoff(`Escolheu o horário, mas não mandou a data de nascimento. (${summary()})`);
    await say('Me manda no formato dia/mês/ano, por favor 😊 (ex.: 15/03/1990)');
    return saveSession(db, message.conversationId, 'nascimento', session!.data, misses + 1);
  }

  // ---------- Etapas: regras primeiro; a IA só quando as regras não entenderam ----------
  const current = inGuided ? (state as GuidedState) : null;
  const input = { settings, state: current, data, misses, text: message.text, services, clientName: client?.name ?? null, today };
  let result = guidedStep(input);
  const stuck = result.kind === 'ask' && current !== null && result.state === current;
  if (stuck && g.useAi && ctx.ai) {
    // Pergunta no meio ("quanto custa?"): responde e repete a pergunta da etapa, sem contar como erro.
    if (message.text.includes('?')) {
      const keyword = matchKeyword(message.text, settings.keywords);
      const answer = keyword?.text || (keyword?.quickReplyId ? null : await aiShortAnswer(ctx, message.text));
      if (keyword?.quickReplyId) await sendQuickReply(ctx, null, message.conversationId, keyword.quickReplyId);
      if (answer) await say(answer);
      if (answer || keyword?.quickReplyId) {
        await say(guidedQuestion(settings, current!, { ...data, ...(result.kind === 'ask' ? result.data : {}) }, services));
        return save(current!, {}, misses);
      }
    }
    const hints = await aiHints(ctx, current!, message.text, services, today);
    if (hints) result = guidedStep({ ...input, hints });
  }

  data = result.data;
  if (result.kind === 'handoff') return handoff(result.reason, result.say);
  for (const line of result.say) await say(line);
  if (result.kind === 'ask') return save(result.state, {}, result.misses);
  return offerSlots();
}

/**
 * Cliente esperando a atendente além do combinado: o robô manda "só mais um instantinho" (uma vez)
 * e avisa a equipe de novo. Roda junto com os avisos, a cada minuto.
 */
export async function remindWaitingClients(ctx: Ctx, now = new Date()): Promise<void> {
  const settings = await getBotSettings(ctx.db);
  if (!settings.enabled) return;
  const { rows } = await ctx.db.query<{ conversation_id: string; data: SessionData; contact_name: string | null; phone: string }>(
    `SELECT b.conversation_id, b.data, cv.contact_name, cv.phone FROM bot_sessions b JOIN conversations cv ON cv.id = b.conversation_id
      WHERE b.state = 'atendente' AND b.data ? 'waitingSince' AND NOT (b.data ? 'reminded')
        AND (b.data->>'waitingSince')::timestamptz < $1::timestamptz - make_interval(mins => $2)
        AND (b.data->>'waitingSince')::timestamptz > $1::timestamptz - interval '12 hours'
        AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = b.conversation_id AND m.direction = 'out'
                         AND m.created_at > (b.data->>'waitingSince')::timestamptz)`,
    [now.toISOString(), settings.guided.waitMinutes],
  );
  for (const r of rows) {
    const name = r.data.guided?.name ?? '';
    await ctx.db.query(`UPDATE bot_sessions SET data = data || '{"reminded": true}'::jsonb WHERE conversation_id = $1`, [r.conversation_id]);
    await sendMessage(ctx, null, r.conversation_id, fillTemplate(settings.guided.stillWaitingText, { primeiroNome: name.split(' ')[0] ?? '', nome: name }));
    await notify(
      ctx.db,
      {
        kind: 'robo_atendente',
        title: 'Cliente ainda esperando a atendente',
        body: `${name || r.contact_name || r.phone} espera há mais de ${settings.guided.waitMinutes} min. O robô pediu um instantinho; responda logo para não perder a cliente.`,
        link: `/whatsapp/${r.conversation_id}`,
        dedupeKey: `robo-espera:${r.conversation_id}:${r.data.waitingSince}`,
      },
      { screen: 'whatsapp' },
    );
  }
}
