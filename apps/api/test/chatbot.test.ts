import { DEFAULT_CHATBOT_SETTINGS, matchKeyword, parseBirthDate, pickNumber, wantsMenu } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let admin: string;
let julya: string;
let designId: string;

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 60, priceCents: 5000 })).json().id;
  await call(app, 'POST', '/api/services', admin, { name: 'Henna', durationMin: 30, priceCents: 6500 });
  const yara = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara Lima', serviceIds: [designId] })).json().id;
  // Aberto o dia todo, todos os dias: o teste não depende da hora em que roda.
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '00:00', end: '23:59' }));
  await call(app, 'PUT', '/api/hours/studio', admin, week);
  await call(app, 'PUT', `/api/professionals/${yara}/hours`, admin, week);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

let seq = 0;
const says = (text: string, phone = '5532991181088', name = 'Bia') =>
  app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone, contactName: name, providerMessageId: `B-${++seq}`, text }],
  });
const last = () => sim.sent.at(-1)?.text ?? '';
async function enable(patch: Record<string, unknown> = {}) {
  const res = await call(app, 'PUT', '/api/chatbot/settings', admin, { ...DEFAULT_CHATBOT_SETTINGS, enabled: true, onOutsideHours: false, ...patch });
  expect(res.statusCode).toBe(200);
}

describe('regras do robô', () => {
  it('entende números, "menu", palavras-chave e datas de nascimento', () => {
    expect(pickNumber('1')).toBe(1);
    expect(pickNumber(' 2. ')).toBe(2);
    expect(pickNumber('opção 3')).toBe(3);
    expect(pickNumber('1️⃣')).toBe(1);
    expect(pickNumber('quero o 1')).toBeNull();
    expect(wantsMenu('Menu')).toBe(true);
    expect(wantsMenu('Início')).toBe(true);
    const kws = [{ words: ['preço', 'quanto custa'], text: 'a' }];
    expect(matchKeyword('Oi, qual o PRECO?', kws)).toBe(kws[0]);
    expect(matchKeyword('quanto custa a henna', kws)).toBe(kws[0]);
    expect(matchKeyword('apreço', kws)).toBeNull();
    expect(parseBirthDate('15/03/1990')).toBe('1990-03-15');
    expect(parseBirthDate('15031990')).toBe('1990-03-15');
    expect(parseBirthDate('31/02/1990')).toBeNull();
    expect(parseBirthDate('ontem')).toBeNull();
  });
});

describe('robô de atendimento', () => {
  it('desligado não responde; só a admin configura', async () => {
    await says('Oi');
    expect(sim.sent).toHaveLength(0);
    expect((await call(app, 'GET', '/api/chatbot/settings', julya)).statusCode).toBe(403);
  });

  it('conversa nova recebe o menu; agenda com cliente nova do começo ao fim', async () => {
    await enable();
    await says('Oi, boa tarde');
    expect(last()).toContain('Olá, Bia! 💖 Bem-vinda à Browtique');
    expect(last()).toContain('*1.* Agendar horário');
    expect((await call(app, 'GET', '/api/chatbot/active', julya)).json()).toHaveLength(1);

    await says('2');
    expect(last()).toContain('• Design – R$ 50,00');
    expect(last()).toContain('• Henna – R$ 65,00');

    await says('1');
    expect(last()).toContain('Qual serviço você quer agendar?');
    await says('1'); // Design
    expect(last()).toContain('Estes são os próximos horários livres:');
    expect(last()).toContain('com a Yara');
    expect(last()).toContain('*4.* Outro dia ou horário');
    await says('1');
    expect(last()).toContain('nome completo');
    await says('Bia');
    expect(last()).toContain('nome e sobrenome');
    await says('Bia Lima');
    expect(last()).toContain('data de nascimento');
    await says('15/03/1990');
    expect(last()).toMatch(/^Prontinho, Bia! ✅ Seu horário de Design ficou para .+ às \d\d:\d\d com a Yara\. Até lá! 💖$/);

    const { rows } = await db.query<{ name: string; birth_date: string }>(
      `SELECT c.name, c.birth_date::text FROM appointments a JOIN clients c ON c.id = a.client_id`,
    );
    expect(rows).toEqual([{ name: 'Bia Lima', birth_date: '1990-03-15' }]);
    expect((await call(app, 'GET', '/api/chatbot/active', julya)).json()).toHaveLength(0);

    // Depois de marcar, o robô não puxa assunto de novo.
    const before = sim.sent.length;
    await says('Obrigada!');
    expect(sim.sent).toHaveLength(before);
  });

  it('"falar com atendente" avisa a equipe e o robô para; quando a equipe responde, ele não volta', async () => {
    await enable();
    await says('Oi');
    await says('4');
    expect(last()).toContain('Já chamei uma das meninas');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    expect(conv.attention.text).toBe('Pediu para falar com uma atendente.');
    const before = sim.sent.length;
    await says('1');
    expect(sim.sent).toHaveLength(before);

    await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/messages`, julya, { text: 'Oi Bia! Me conta' });
    await says('menu');
    expect(sim.sent).toHaveLength(before + 1); // só a mensagem da Julya
  });

  it('não entendeu duas vezes: chama a equipe', async () => {
    await enable();
    await says('Oi');
    await says('qual horário vocês têm sábado?');
    expect(last()).toContain('Não entendi');
    await says('???');
    expect(last()).toContain('Já chamei uma das meninas');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    expect(conv.attention.text).toContain('não entendeu');
  });

  it('palavra-chave responde a qualquer momento; cliente antiga não recebe o menu sem gatilho', async () => {
    await enable({ keywords: [{ words: ['endereço', 'onde fica'], text: 'Rua Halfeld 525 📍', quickReplyId: null }] });
    await says('Oi', '5532988887777', 'Ana');
    await says('onde fica o studio?', '5532988887777', 'Ana');
    expect(last()).toBe('Rua Halfeld 525 📍');
  });

  it('cliente cadastrada agenda sem precisar informar nome', async () => {
    await call(app, 'POST', '/api/clients', admin, { name: 'Carla Dias', phone: '32977776666', birthDate: '1992-01-02' });
    await enable();
    await says('Oi', '5532977776666', 'Carla');
    expect(last()).toContain('Olá, Carla!');
    await says('1', '5532977776666');
    await says('1', '5532977776666');
    await says('2', '5532977776666');
    expect(last()).toContain('Prontinho, Carla!');
  });
});

describe('submenus do robô', () => {
  it('abre o submenu, responde lá dentro e "0" volta um nível', async () => {
    await enable({
      options: [
        {
          label: 'Cuidados',
          action: 'submenu',
          text: 'Sobre qual procedimento?',
          quickReplyId: null,
          options: [
            { label: 'Henna', action: 'texto', text: 'Evite molhar por 24 h 💧', quickReplyId: null, options: [] },
            { label: 'Brow lamination', action: 'texto', text: 'Nada de maquiagem por 48 h ✨', quickReplyId: null, options: [] },
          ],
        },
        { label: 'Falar com uma atendente', action: 'atendente', text: '', quickReplyId: null, options: [] },
      ],
    });
    await says('Oi');
    expect(last()).toContain('*1.* Cuidados');
    await says('1');
    expect(last()).toBe('Sobre qual procedimento?\n\n*1.* Henna\n*2.* Brow lamination\n*0.* Voltar');
    await says('2');
    expect(sim.sent.at(-2)!.text).toBe('Nada de maquiagem por 48 h ✨');
    await says('1'); // continua no submenu
    expect(sim.sent.at(-2)!.text).toBe('Evite molhar por 24 h 💧');
    await says('0');
    expect(last()).toContain('*1.* Cuidados\n*2.* Falar com uma atendente');
    expect(last()).not.toContain('Voltar');
  });

  it('recusa submenu sem opções', async () => {
    const res = await call(app, 'PUT', '/api/chatbot/settings', admin, {
      ...DEFAULT_CHATBOT_SETTINGS,
      options: [{ label: 'Vazio', action: 'submenu', text: '', quickReplyId: null, options: [] }],
    });
    expect(res.statusCode).toBe(400);
  });
});
