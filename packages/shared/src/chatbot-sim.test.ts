import { describe, expect, it } from 'vitest';
import { DEFAULT_CHATBOT_SETTINGS, type ChatbotSettings } from './chatbot';
import { BOT_SIM_START, simulateBot } from './chatbot-sim';

const settings: ChatbotSettings = {
  ...DEFAULT_CHATBOT_SETTINGS,
  keywords: [
    {
      words: ['pix'],
      text: 'Nossa chave Pix é o telefone.',
      quickReplyId: null,
    },
  ],
  options: [
    {
      label: 'Endereço',
      action: 'texto',
      text: 'Rua Halfeld 525',
      quickReplyId: null,
      options: [],
    },
    {
      label: 'Procedimentos',
      action: 'submenu',
      text: 'Sobre qual?',
      quickReplyId: null,
      options: [
        {
          label: 'Henna',
          action: 'texto',
          text: 'A henna dura 15 dias.',
          quickReplyId: null,
          options: [],
        },
      ],
    },
    {
      label: 'Atendente',
      action: 'atendente',
      text: '',
      quickReplyId: null,
      options: [],
    },
  ],
};

describe('simulateBot', () => {
  it('começa com as boas-vindas e o menu, com o nome da cliente', () => {
    const r = simulateBot(settings, BOT_SIM_START, 'oi');
    expect(r.replies[0]!.text).toContain('Olá, Maria!');
    expect(r.replies[0]!.text).toContain('*1.* Endereço');
    expect(r.state.started).toBe(true);
  });

  it('fora do horário usa a mensagem de fora do horário', () => {
    const r = simulateBot(settings, BOT_SIM_START, 'oi', {
      outsideHours: true,
    });
    expect(r.replies[0]!.text).toContain('fora do horário');
  });

  it('entra no submenu, responde a opção e volta com 0', () => {
    let st = simulateBot(settings, BOT_SIM_START, 'oi').state;
    const sub = simulateBot(settings, st, '2');
    expect(sub.replies[0]!.text).toContain('Sobre qual?');
    expect(sub.replies[0]!.text).toContain('*0.* Voltar');
    st = sub.state;
    expect(simulateBot(settings, st, '1').replies[0]!.text).toBe('A henna dura 15 dias.');
    expect(simulateBot(settings, st, '0').state.path).toEqual([]);
  });

  it('palavra-chave responde antes do menu', () => {
    expect(simulateBot(settings, BOT_SIM_START, 'qual o pix?').replies[0]!.text).toContain('chave Pix');
  });

  it('não entendeu duas vezes chama a atendente e depois fica quieto', () => {
    let st = simulateBot(settings, BOT_SIM_START, 'oi').state;
    const a = simulateBot(settings, st, 'banana');
    expect(a.replies[0]!.text).toContain('Não entendi');
    st = simulateBot(settings, a.state, 'banana').state;
    expect(st.handoff).toBe(true);
    expect(simulateBot(settings, st, 'oi').replies[0]!.note).toBe(true);
  });

  it('agendar mostra a mensagem de horário marcado com um exemplo preenchido', () => {
    const st = simulateBot(
      { ...settings, options: [{ label: 'Agendar', action: 'agendar', text: '', quickReplyId: null, options: [] }] },
      BOT_SIM_START,
      'oi',
    ).state;
    const r = simulateBot({ ...settings, options: [{ label: 'Agendar', action: 'agendar', text: '', quickReplyId: null, options: [] }] }, st, '1');
    expect(r.replies[0]!.note).toBe(true);
    expect(r.replies[1]!.text).toContain('Design com Henna');
    expect(r.replies[1]!.text).not.toContain('#');
  });

  it('opção de atendente chama a equipe', () => {
    const st = simulateBot(settings, BOT_SIM_START, 'oi').state;
    const r = simulateBot(settings, st, '3');
    expect(r.replies[0]!.text).toBe(settings.handoffText);
    expect(r.state.handoff).toBe(true);
  });
});
