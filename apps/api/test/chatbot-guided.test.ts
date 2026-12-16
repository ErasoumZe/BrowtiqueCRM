import { DEFAULT_CHATBOT_SETTINGS } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { AiClient, AiRequest } from '../src/modules/ai/ai.client';
import { remindWaitingClients } from '../src/modules/chatbot/chatbot.service';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let admin: string;
let ctxForTick: Parameters<typeof remindWaitingClients>[0];

/** IA falsa: guarda o que recebeu (para conferir que não vai telefone nem histórico) e devolve o JSON combinado. */
function fakeAi(answer: string) {
  const calls: AiRequest[] = [];
  const ai: AiClient = {
    async complete(req) {
      calls.push(req);
      return answer;
    },
  };
  return { ai, calls };
}

async function setup(ai: AiClient | null = null) {
  const made = await makeTestApp(testConfig, undefined, ai);
  ({ app, db } = made);
  sim = made.whatsapp;
  ctxForTick = { db, whatsapp: sim, events: made.events, ai } as unknown as Parameters<typeof remindWaitingClients>[0];
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'loren@browtique.test');
  const henna = (await call(app, 'POST', '/api/services', admin, { name: 'Design com Henna', durationMin: 60, priceCents: 7000 })).json().id;
  await call(app, 'POST', '/api/services', admin, { name: 'Epilação do Buço', durationMin: 15, priceCents: 2000 });
  const yara = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara Lima', serviceIds: [henna] })).json().id;
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '00:00', end: '23:59' }));
  await call(app, 'PUT', '/api/hours/studio', admin, week);
  await call(app, 'PUT', `/api/professionals/${yara}/hours`, admin, week);
  const res = await call(app, 'PUT', '/api/chatbot/settings', admin, { ...DEFAULT_CHATBOT_SETTINGS, enabled: true, onOutsideHours: false, mode: 'guiada' });
  expect(res.statusCode).toBe(200);
}
afterEach(async () => {
  await app.close();
  await db.close();
});

let seq = 0;
const says = (text: string, phone = '5532991181088', name = 'Bia 💕') =>
  app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone, contactName: name, providerMessageId: `G-${++seq}`, text }],
  });
const last = () => sim.sent.at(-1)?.text ?? '';
const all = () => sim.sent.map((m) => m.text).join('\n---\n');

describe('conversa guiada do robô', () => {
  it('cliente do anúncio: saudação, nome (recusa "tudo bem"), já é cliente, dia, horários, nascimento e marcado', async () => {
    await setup();
    await says('Olá! Quero saber mais sobre Design com Henna');
    expect(all()).toContain('Aqui é da Browtique');
    expect(last()).toContain('como posso te chamar');

    await says('tudo bem sim e vc?');
    expect(last()).toContain('qual é o seu nome');

    await says('Ana');
    expect(last()).toContain('Você já é nossa cliente'); // o serviço já veio do anúncio
    await says('primeira vez');
    expect(last()).toContain('Qual dia e período');
    await says('qualquer dia');
    expect(last()).toContain('Tenho estes horários livres');
    expect(last()).toContain('com a Yara');
    expect(last()).toContain('*4.* Outro dia ou horário');

    await says('1');
    expect(last()).toContain('data de nascimento');
    await says('15/03/1990');
    expect(last()).toMatch(/^Prontinho, Ana! ✅ Seu horário de Design com Henna/);

    const { rows } = await db.query<{ name: string }>(`SELECT c.name FROM appointments a JOIN clients c ON c.id = a.client_id`);
    expect(rows).toEqual([{ name: 'Ana' }]);
  });

  it('assunto de saúde vai direto para a atendente, com tempo de espera e aviso no sino', async () => {
    await setup();
    await says('oi');
    await says('Carla');
    await says('tenho alergia, posso fazer a henna?');
    expect(last()).toContain('Ela te responde em até 10 minutos');
    const { rows } = await db.query<{ attention: string }>(`SELECT attention FROM conversations`);
    expect(rows[0]!.attention).toContain('Falou de saúde');
    expect(rows[0]!.attention).toContain('nome: Carla');
    const bell = await db.query(`SELECT 1 FROM notifications WHERE kind = 'robo_atendente'`);
    expect(bell.rows.length).toBeGreaterThan(0);

    // Ninguém respondeu: depois do tempo combinado, o robô pede um instantinho (uma vez só) e avisa de novo.
    const later = new Date(Date.now() + 11 * 60_000);
    await remindWaitingClients(ctxForTick, later);
    expect(last()).toBe('Só mais um instantinho, Carla! Ela já vai falar com você 💖');
    const count = sim.sent.length;
    await remindWaitingClients(ctxForTick, new Date(Date.now() + 20 * 60_000));
    expect(sim.sent.length).toBe(count);
    const again = await db.query(`SELECT 1 FROM notifications WHERE title = 'Cliente ainda esperando a atendente'`);
    expect(again.rows.length).toBeGreaterThan(0);
  });

  it('a IA ajuda a entender frase livre e recebe só a mensagem mascarada', async () => {
    const { ai, calls } = fakeAi('{"weekday": null, "period": null, "anyDay": true}');
    await setup(ai);
    await says('oi');
    await says('Ana');
    await says('2'); // Epilação do Buço... depois muda
    await says('já sou');
    await says('pode ser quando tiver vaga, meu cel é 32 99999-8888');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.prompt).toContain('[número]');
    expect(calls[0]!.prompt).not.toContain('99999');
    expect(calls[0]!.prompt).not.toContain('5532991181088');
    expect(calls[0]!.json).toBe(true);
  });

  it('assunto de saúde nunca vai para a IA', async () => {
    const { ai, calls } = fakeAi('{}');
    await setup(ai);
    await says('oi');
    await says('Ana');
    await says('estou grávida, pode?');
    expect(calls).toHaveLength(0);
    expect(last()).toContain('Ela te responde em até');
  });

  it('conversa parada há mais de 30 dias conta como nova; parada há poucos dias, não', async () => {
    await setup();
    await says('oi');
    expect(all()).toContain('Aqui é da Browtique');
    // A conversa "envelhece" 5 dias: a cliente volta e o robô fica quieto (já é conversa em andamento).
    await db.query(`UPDATE messages SET created_at = created_at - interval '5 days'`);
    await db.query('DELETE FROM bot_sessions');
    let count = sim.sent.length;
    await says('oi, voltei');
    expect(sim.sent.length).toBe(count);
    // Agora 40 dias parada: conta como nova e o robô atende de novo.
    await db.query(`UPDATE messages SET created_at = created_at - interval '40 days'`);
    count = sim.sent.length;
    await says('Olá! Quero saber mais sobre Design com Henna');
    expect(sim.sent.length).toBeGreaterThan(count);
    expect(last()).toContain('como posso te chamar');
  });

  it('número de teste: sempre atende, mesmo com a equipe tendo respondido, e "recomeçar" volta do zero', async () => {
    await setup();
    await call(app, 'PUT', '/api/chatbot/settings', admin, {
      ...DEFAULT_CHATBOT_SETTINGS,
      enabled: true,
      onOutsideHours: false,
      onFirstMessage: false,
      mode: 'guiada',
      testPhones: ['(32) 99118-1088'],
    });
    await says('oi');
    expect(last()).toContain('como posso te chamar');
    await says('Ana');
    expect(last()).toContain('Qual procedimento');
    await says('recomeçar');
    expect(all().split('---').at(-2)).toContain('Aqui é da Browtique');
    expect(last()).toContain('como posso te chamar');
    // Outro número, nas mesmas condições (conversa nova desligada), não é atendido.
    const before = sim.sent.length;
    await says('oi', '5532988887777', 'Outra');
    expect(sim.sent.length).toBe(before);
  });
});
