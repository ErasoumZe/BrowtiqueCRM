import { describe, expect, it } from 'vitest';
import { DEFAULT_CHATBOT_SETTINGS, type ChatbotSettings } from './chatbot';
import {
  extractName,
  guidedStep,
  maskForAi,
  matchService,
  mentionsHealth,
  parsePreference,
  parseReturning,
  slotMatches,
  wantsHuman,
  type GuidedInput,
} from './chatbot-guided';

const services = [
  { id: 's1', name: 'Design com Henna' },
  { id: 's2', name: 'Design Simples' },
  { id: 's3', name: 'Epilação do Buço' },
  { id: 's4', name: 'Lash Lifting' },
];
const settings: ChatbotSettings = { ...DEFAULT_CHATBOT_SETTINGS, mode: 'guiada' };
const TODAY = '2026-12-16'; // quarta-feira

describe('extractName', () => {
  it('aceita nomes e tira cumprimentos', () => {
    expect(extractName('Ana')).toBe('Ana');
    expect(extractName('ana paula')).toBe('Ana Paula');
    expect(extractName('Oi, Juliana')).toBe('Juliana');
    expect(extractName('Juliana, tudo bem e vc?')).toBe('Juliana');
    expect(extractName('meu nome é Carla')).toBe('Carla');
    expect(extractName('sou a Bia, quero fazer henna')).toBe('Bia');
    expect(extractName('Me chamo Márcia.')).toBe('Márcia');
  });

  it('não confunde resposta com nome', () => {
    for (const t of [
      'tudo bem',
      'Tudo bem e você?',
      'sim',
      'oi',
      'bom dia!',
      'quero saber o valor',
      'quanto custa a henna?',
      'ok obrigada',
      '32999998888',
      'vi no instagram',
    ])
      expect(extractName(t), t).toBeNull();
  });

  it('na primeira mensagem só aceita nome explícito', () => {
    expect(extractName('Ana', { requireMarker: true })).toBeNull();
    expect(extractName('Oi! Me chamo Ana e quero henna', { requireMarker: true })).toBe('Ana');
  });
});

describe('entender serviço, cliente e dia', () => {
  it('serviço pelo número ou pelas palavras (inclusive da mensagem do anúncio)', () => {
    expect(matchService('1', services)?.id).toBe('s1');
    expect(matchService('Olá! Quero saber mais sobre Design com Henna', services)?.id).toBe('s1');
    expect(matchService('buço', services)?.id).toBe('s3');
    expect(matchService('lash', services)?.id).toBe('s4');
    expect(matchService('design', services)).toBeNull(); // dois "design": pergunta de novo
    expect(matchService('tudo bem', services)).toBeNull();
  });

  it('já é cliente ou primeira vez', () => {
    expect(parseReturning('1')).toBe(true);
    expect(parseReturning('já sou')).toBe(true);
    expect(parseReturning('primeira vez')).toBe(false);
    expect(parseReturning('ainda não')).toBe(false);
    expect(parseReturning('hmm')).toBeNull();
  });

  it('dia e período', () => {
    expect(parsePreference('sábado de manhã', TODAY)).toEqual({ weekday: 6, period: 'manha' });
    expect(parsePreference('amanhã à tarde', TODAY)).toEqual({ date: '2026-12-17', period: 'tarde' });
    expect(parsePreference('dia 20/12', TODAY)).toEqual({ date: '2026-12-20' });
    expect(parsePreference('qualquer dia', TODAY)).toEqual({ any: true });
    expect(parsePreference('tanto faz, de noite', TODAY)).toEqual({ any: true, period: 'noite' });
    expect(parsePreference('acho que sexta de tardezinha que horas tem?', TODAY)).toEqual({ weekday: 5, period: 'tarde' });
    expect(parsePreference('segunda de manhãzinha', TODAY)).toEqual({ weekday: 1, period: 'manha' });
    expect(parsePreference('sábado à noitinha', TODAY)).toEqual({ weekday: 6, period: 'noite' });
    expect(parsePreference('amanhã de manhã', TODAY)).toEqual({ date: '2026-12-17', period: 'manha' });
    expect(parsePreference('não sei', TODAY)).toBeNull();
  });

  it('horário combina com a preferência', () => {
    expect(slotMatches({ date: '2026-12-19', start: '09:00' }, { weekday: 6, period: 'manha' })).toBe(true);
    expect(slotMatches({ date: '2026-12-19', start: '14:00' }, { weekday: 6, period: 'manha' })).toBe(false);
    expect(slotMatches({ date: '2026-12-18', start: '09:00' }, { any: true })).toBe(true);
  });

  it('saúde, pedido de atendente e máscara para a IA', () => {
    expect(mentionsHealth('tenho alergia a henna')).toBe(true);
    expect(mentionsHealth('estou grávida, posso fazer?')).toBe(true);
    expect(mentionsHealth('quero fazer sábado')).toBe(false);
    expect(wantsHuman('quero falar com uma atendente')).toBe(true);
    expect(maskForAi('meu zap é (32) 99999-8888 e email ana@x.com')).toBe('meu zap é [número] e email [e-mail]');
  });
});

describe('guidedStep (conversa completa)', () => {
  const base = (over: Partial<GuidedInput>): GuidedInput => ({ settings, state: null, data: {}, misses: 0, text: 'oi', services, today: TODAY, ...over });

  it('cliente do anúncio: saúda, já sabe o serviço e pede o nome; "tudo bem" não vale como nome', () => {
    const r1 = guidedStep(base({ text: 'Olá! Quero saber mais sobre Design com Henna' }));
    expect(r1.kind).toBe('ask');
    if (r1.kind !== 'ask') return;
    expect(r1.say[0]).toContain('Browtique');
    expect(r1.say[1]).toContain('como posso te chamar');
    expect(r1.data.serviceId).toBe('s1');
    expect(r1.state).toBe('g_nome');

    const r2 = guidedStep(base({ state: r1.state, data: r1.data, text: 'tudo bem sim e vc?' }));
    expect(r2.kind === 'ask' && r2.state).toBe('g_nome');
    expect(r2.say[0]).toContain('qual é o seu nome');

    const r3 = guidedStep(base({ state: 'g_nome', data: r1.data, misses: 1, text: 'Ana' }));
    expect(r3.kind === 'ask' && r3.state).toBe('g_cliente'); // serviço já veio do anúncio
    expect(r3.say[0]).toContain('1.* Já sou cliente');

    const r4 = guidedStep(base({ state: 'g_cliente', data: r3.data, text: 'primeira vez' }));
    expect(r4.kind === 'ask' && r4.state).toBe('g_periodo');
    expect(r4.say[0]).not.toContain('#primeiroNome');

    const r5 = guidedStep(base({ state: 'g_periodo', data: r4.data, text: 'sábado de manhã' }));
    expect(r5.kind).toBe('slots');
    expect(r5.data).toMatchObject({ name: 'Ana', serviceId: 's1', returning: false, pref: { weekday: 6, period: 'manha' } });
  });

  it('cliente cadastrada pula nome e "já é cliente"', () => {
    const r = guidedStep(base({ text: 'oi', clientName: 'Maria Souza' }));
    expect(r.kind === 'ask' && r.state).toBe('g_servico');
    expect(r.say[1]).toContain('Prazer, Maria!');
    expect(r.say[1]).toContain('*1.* Design com Henna');
  });

  it('não entendeu duas vezes na mesma etapa: chama a atendente com o resumo', () => {
    const r = guidedStep(base({ state: 'g_servico', data: { name: 'Ana' }, misses: 1, text: 'hmm' }));
    expect(r.kind).toBe('handoff');
    if (r.kind !== 'handoff') return;
    expect(r.reason).toContain('nome: Ana');
    expect(r.say[0]).toContain('até 10 minutos');
  });

  it('assunto de saúde vai direto para a equipe', () => {
    const r = guidedStep(base({ state: 'g_periodo', data: { name: 'Ana' }, text: 'tenho alergia, posso fazer henna?' }));
    expect(r.kind).toBe('handoff');
  });

  it('dica da IA preenche o que as regras não entenderam', () => {
    const r = guidedStep(
      base({
        state: 'g_periodo',
        data: { name: 'Ana', serviceId: 's1', returning: true },
        text: 'pode ser no fim de semana cedinho',
        hints: { weekday: 6, period: 'manha' },
      }),
    );
    expect(r.kind).toBe('slots');
  });
});

describe('número de teste e recomeçar', () => {
  it('reconhece o número com ou sem 55, com ou sem o 9', async () => {
    const { isTestPhone, wantsRestart } = await import('./chatbot');
    expect(isTestPhone('+5532985255306', ['32 98525-5306'])).toBe(true);
    expect(isTestPhone('553285255306', ['(32) 98525-5306'])).toBe(true);
    expect(isTestPhone('+5532985255306', ['+55 32 98525-5306'])).toBe(true);
    expect(isTestPhone('+5531985255306', ['32 98525-5306'])).toBe(false);
    expect(isTestPhone('+5532985255307', ['32 98525-5306'])).toBe(false);
    expect(isTestPhone('+5532985255306', [])).toBe(false);
    expect(wantsRestart('Recomeçar')).toBe(true);
    expect(wantsRestart('quero recomeçar o cabelo')).toBe(false);
  });
});
