import { fillTemplate } from './automations';
import { matchKeyword, menuText, optionsAt, pickNumber, wantsBack, wantsMenu, type ChatbotSettings } from './chatbot';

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
  } = {},
): { state: BotSimState; replies: BotSimReply[] } {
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
