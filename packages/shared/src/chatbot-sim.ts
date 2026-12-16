import { fillTemplate } from './automations';
import { matchKeyword, menuText, optionsAt, parseBirthDate, pickNumber, wantsBack, wantsMenu, type ChatbotSettings } from './chatbot';
import {
  describePreference,
  guidedStep,
  mentionsHealth,
  parsePreference,
  slotMatches,
  wantsHuman,
  WEEKDAY_NAMES,
  type GuidedData,
  type GuidedService,
  type GuidedState,
} from './chatbot-guided';
import { addDays, weekdayOf } from './schedule';

/**
 * Simulador do robô para a tela do editor: segue as mesmas regras do menu do robô de verdade
 * (chatbot.service), mas não manda nada nem mexe na agenda. Agendar e valores viram uma nota.
 */
export interface BotSimState {
  /** Já está conversando com o robô (o menu foi mostrado). */
  started: boolean;
  /** Números escolhidos até o submenu atual. */
  path: number[];
  misses: number;
  /** Chamou a atendente: o robô fica quieto. */
  handoff: boolean;
  /** Conversa guiada: etapa e o que a cliente já contou. */
  guided?: { step: GuidedState | 'g_horario' | 'nascimento'; data: GuidedData; slots?: string[] };
}

export interface BotSimReply {
  text: string;
  /** Nota explicando o que o robô faria (não é mensagem para a cliente). */
  note?: boolean;
}

export const BOT_SIM_START: BotSimState = {
  started: false,
  path: [],
  misses: 0,
  handoff: false,
};

export function simulateBot(
  settings: ChatbotSettings,
  state: BotSimState,
  text: string,
  opts: {
    outsideHours?: boolean;
    firstName?: string;
    replyTitle?: (id: string) => string;
    services?: GuidedService[];
    today?: string;
  } = {},
): { state: BotSimState; replies: BotSimReply[] } {
  if (settings.mode === 'guiada') return simulateGuided(settings, state, text, opts);
  const replies: BotSimReply[] = [];
  const name = opts.firstName ?? 'Maria';
  const say = (t: string) => replies.push({ text: fillTemplate(t, { primeiroNome: name, nome: name }) });
  const note = (t: string) => replies.push({ text: t, note: true });
  const quick = (id: string) => note(`Manda a resposta rápida "${opts.replyTitle?.(id) ?? 'escolhida'}" (com fotos, áudios…).`);
  const showMenu = (intro: string | null, path: number[]) => {
    const list = optionsAt(settings.options, path);
    const back = path.length ? '\n*0.* Voltar' : '';
    say(`${intro ? `${intro}\n\n` : ''}${menuText(list)}${back}`);
    return {
      state: { started: true, path, misses: 0, handoff: false },
      replies,
    };
  };
  const handoff = () => {
    say(settings.handoffText);
    note('Conversa marcada como "precisa de atenção" e a equipe é avisada no sino. O robô fica quieto nela.');
    return { state: { ...state, handoff: true }, replies };
  };
  const keyword = () => {
    const k = matchKeyword(text, settings.keywords);
    if (!k) return false;
    if (k.quickReplyId) quick(k.quickReplyId);
    else say(k.text);
    return true;
  };

  if (state.handoff) {
    note('O robô não responde mais: uma atendente assumiu a conversa. Toque em "Recomeçar".');
    return { state, replies };
  }

  if (!state.started) {
    if (keyword()) return { state, replies };
    return showMenu(opts.outsideHours ? settings.outsideHoursText : settings.welcomeText, []);
  }

  if (wantsMenu(text)) return showMenu(null, []);
  if (wantsBack(text)) return showMenu(null, state.path.slice(0, -1));
  const number = pickNumber(text);
  const option = number ? optionsAt(settings.options, state.path)[number - 1] : undefined;
  if (option?.action === 'submenu') return showMenu(option.text || option.label, [...state.path, number! - 1]);
  if (!option) {
    if (keyword()) return { state, replies };
    const misses = state.misses + 1;
    if (misses >= 2) return handoff();
    say(settings.notUnderstoodText);
    return { state: { ...state, misses }, replies };
  }
  if (option.action === 'atendente') return handoff();
  if (option.action === 'texto') {
    if (option.quickReplyId) quick(option.quickReplyId);
    else say(option.text);
    say('Posso ajudar em mais alguma coisa? Responda "menu" para ver as opções 💖');
  } else if (option.action === 'precos') {
    note('Manda a lista de serviços com os valores do cadastro (Serviços e horários).');
  } else {
    note('Pergunta o serviço, mostra os próximos horários livres, pede nome e nascimento e marca na agenda.');
    // Exemplo de horário para mostrar como a mensagem fica.
    replies.push({
      text: fillTemplate(settings.bookedText, {
        primeiroNome: name,
        nome: name,
        servico: 'Design com Henna',
        dia: 'sexta-feira',
        dataExtenso: '19 de dezembro',
        hora: '14:00',
        profissional: 'Julya',
      }),
    });
  }
  return { state: { ...state, misses: 0 }, replies };
}

const EXAMPLE_TIMES = ['09:00', '14:00', '19:00'];
const EXAMPLE_PROS = ['Julya', 'Elisangela', 'Yara'];

/** Horários de exemplo (o simulador não olha a agenda de verdade). */
function exampleSlots(today: string, data: GuidedData): string[] {
  const out: string[] = [];
  for (let d = 1; d <= 21 && out.length < 3; d++) {
    const date = addDays(today, d);
    for (const start of EXAMPLE_TIMES) {
      if (out.length < 3 && slotMatches({ date, start }, data.pref)) {
        const wd = WEEKDAY_NAMES[weekdayOf(date)]!;
        out.push(`${wd.charAt(0).toUpperCase()}${wd.slice(1, 3)} ${date.slice(8, 10)}/${date.slice(5, 7)} às ${start} com a ${EXAMPLE_PROS[out.length]}`);
      }
    }
  }
  return out;
}

/** Simulador da conversa guiada: as mesmas regras do robô (sem IA, sem agenda de verdade). */
function simulateGuided(
  settings: ChatbotSettings,
  state: BotSimState,
  text: string,
  opts: { outsideHours?: boolean; services?: GuidedService[]; today?: string },
): { state: BotSimState; replies: BotSimReply[] } {
  const g = settings.guided;
  const replies: BotSimReply[] = [];
  const services = opts.services ?? [];
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  let data: GuidedData = state.guided?.data ?? {};
  const step = state.guided?.step ?? null;
  const name = () => (data.name ?? '').split(' ')[0] ?? '';
  const say = (t: string) => replies.push({ text: fillTemplate(t, { primeiroNome: name(), nome: data.name ?? '', minutos: String(g.waitMinutes) }) });
  const note = (t: string) => replies.push({ text: t, note: true });
  const handoff = (why: string, lines?: string[]) => {
    if (lines) lines.forEach((l) => replies.push({ text: l }));
    else say(g.waitText);
    note(
      `${why} A conversa fica marcada para a equipe e o sino avisa. Se ninguém responder em ${g.waitMinutes} min, o robô manda "${fillTemplate(g.stillWaitingText, { primeiroNome: name() })}" e avisa de novo.`,
    );
    return { state: { ...state, handoff: true, guided: { step: step ?? 'g_nome', data } }, replies };
  };
  const offer = () => {
    const slots = exampleSlots(today, data);
    const intro = slots.length ? g.slotsIntro : `Pra ${describePreference(data.pref)} não tenho horário livre 🙈`;
    say(`${intro}\n\n${menuText([...slots, 'Outro dia ou horário (falar com uma atendente)'].map((label) => ({ label })))}`);
    note('Horários de exemplo: no WhatsApp de verdade, o robô olha a agenda livre.');
    return { state: { ...state, started: true, misses: 0, guided: { step: 'g_horario' as const, data, slots } }, replies };
  };

  if (state.handoff) {
    note('O robô não responde mais: uma atendente assumiu a conversa. Toque em "Recomeçar".');
    return { state, replies };
  }
  if (mentionsHealth(text)) return handoff('Falou de saúde: vai direto para a equipe (e nunca para a IA).');
  if (wantsHuman(text)) return handoff('Pediu para falar com uma atendente.');

  if (step === 'g_horario') {
    const slots = state.guided?.slots ?? [];
    const n = pickNumber(text);
    if (n === slots.length + 1) return handoff('Quer outro dia ou horário.');
    if (n && slots[n - 1]) {
      say('Pra finalizar, me diz sua *data de nascimento*? 🎂 (ex.: 15/03/1990) É pra gente lembrar do seu aniversário 💖');
      note('Cliente já cadastrada não precisa: o robô marca direto.');
      return { state: { ...state, misses: 0, guided: { step: 'nascimento', data, slots: [slots[n - 1]!] } }, replies };
    }
    const pref = parsePreference(text, today);
    if (pref) {
      data = { ...data, pref };
      return offer();
    }
    if (state.misses + 1 >= 2) return handoff('O robô não entendeu o horário.');
    say('Me responde com o *número* do horário, por favor 😊 Ou me diz outro dia e período.');
    return { state: { ...state, misses: state.misses + 1 }, replies };
  }

  if (step === 'nascimento') {
    if (parseBirthDate(text)) {
      const slot = state.guided?.slots?.[0] ?? '';
      const [, hora = '', pro = ''] = /às (\S+) com a (\S+)/.exec(slot) ?? [];
      say(
        fillTemplate(settings.bookedText, {
          primeiroNome: name(),
          nome: data.name ?? '',
          servico: services.find((s) => s.id === data.serviceId)?.name ?? 'Design',
          dia: slot.split(' ')[0] ?? '',
          dataExtenso: slot.split(' ')[1] ?? '',
          hora,
          profissional: pro,
        }),
      );
      note('Horário marcado na agenda e cliente cadastrada (no teste, nada é gravado).');
      return { state: { ...state, handoff: true }, replies };
    }
    if (state.misses + 1 >= 2) return handoff('Não mandou a data de nascimento.');
    say('Me manda no formato dia/mês/ano, por favor 😊 (ex.: 15/03/1990)');
    return { state: { ...state, misses: state.misses + 1 }, replies };
  }

  const current = step as GuidedState | null;
  const r = guidedStep({ settings, state: current, data, misses: state.misses, text, services, today });
  data = r.data;
  if (current === null && opts.outsideHours) note('Fora do horário a conversa guiada começa do mesmo jeito.');
  if (r.kind === 'handoff') return handoff('Não entendeu duas vezes seguidas: chamou a equipe com o resumo do que a cliente já contou.', r.say);
  r.say.forEach((t) => replies.push({ text: t }));
  if (r.kind === 'slots') return offer();
  return { state: { ...state, started: true, misses: r.misses, guided: { step: r.state, data } }, replies };
}
