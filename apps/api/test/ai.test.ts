import { DEFAULT_AI_SETTINGS, DEFAULT_CHATBOT_SETTINGS } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import type { AiClient, AiRequest } from '../src/modules/ai/ai.client';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let simulator: { sent: { text: string }[] };
const sim = () => simulator.sent;
afterEach(async () => {
  await app?.close();
  await db?.close();
});

/** IA falsa: guarda o pedido e devolve um texto fixo. */
function fakeAi() {
  const calls: AiRequest[] = [];
  const ai: AiClient = {
    async complete(req) {
      calls.push(req);
      return 'Oi Bia! 💖 O design custa R$ 50,00. Quer que eu veja um horário?';
    },
  };
  return { ai, calls };
}

async function setup(ai: AiClient | null) {
  const made = await makeTestApp(testConfig, undefined, ai);
  ({ app, db } = made);
  simulator = made.whatsapp;
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  const admin = await loginAs(app, 'loren@browtique.test');
  const julya = await loginAs(app, 'julya@browtique.test');
  await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 60, priceCents: 5000 });
  await app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Bia', providerMessageId: 'A1', text: 'Oi! Quanto custa o design?' }],
  });
  const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
  return { admin, julya, convId: conv.id as string };
}

describe('IA no atendimento', () => {
  it('sem chave no servidor: avisa que não está configurada', async () => {
    const { julya, convId } = await setup(null);
    expect((await call(app, 'GET', '/api/ai/status', julya)).json()).toEqual({ configured: false, enabled: false });
    const res = await call(app, 'POST', `/api/ai/conversations/${convId}/suggest`, julya);
    expect(res.statusCode).toBe(503);
    expect(res.json().message).toContain('falta a chave');
  });

  it('desligada pela admin: não chama a IA', async () => {
    const { ai, calls } = fakeAi();
    const { julya, convId } = await setup(ai);
    expect((await call(app, 'POST', `/api/ai/conversations/${convId}/suggest`, julya)).statusCode).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it('sugere resposta com a conversa, os serviços do sistema e a base de conhecimento (que vai para o cache)', async () => {
    const { ai, calls } = fakeAi();
    const { admin, julya, convId } = await setup(ai);
    expect((await call(app, 'PUT', '/api/ai/settings', julya, DEFAULT_AI_SETTINGS)).statusCode).toBe(403);
    await call(app, 'PUT', '/api/ai/settings', admin, { ...DEFAULT_AI_SETTINGS, enabled: true, knowledgeBase: 'Aceitamos Pix e cartão.' });

    const res = await call(app, 'POST', `/api/ai/conversations/${convId}/suggest`, julya);
    expect(res.json()).toEqual({ text: 'Oi Bia! 💖 O design custa R$ 50,00. Quer que eu veja um horário?' });
    expect(calls[0]!.system).toContain('Aceitamos Pix e cartão.');
    expect(calls[0]!.system).not.toContain('Bia'); // nada da conversa nas instruções fixas
    expect(calls[0]!.prompt).toContain('Cliente: Oi! Quanto custa o design?');
    expect(calls[0]!.prompt).toContain('- Design: R$ 50,00 (60 min)');
    expect(calls[0]!.prompt).toContain('Ainda não é cliente cadastrada.');

    const sum = await call(app, 'POST', `/api/ai/conversations/${convId}/summary`, julya);
    expect(sum.statusCode).toBe(200);
    expect(calls[1]!.prompt).toContain('Resuma em até 5 tópicos');
    // Sugestões não saem sozinhas: nada foi enviado para a cliente.
    const msgs = (await call(app, 'GET', `/api/whatsapp/conversations/${convId}/messages`, julya)).json();
    expect(msgs.items ?? msgs).toHaveLength(1);
  });
});

describe('IA: reescrever e responder sozinha', () => {
  it('reescreve o texto da atendente pelo modo pedido', async () => {
    const { ai, calls } = fakeAi();
    const { admin, julya } = await setup(ai);
    await call(app, 'PUT', '/api/ai/settings', admin, { ...DEFAULT_AI_SETTINGS, enabled: true });
    const res = await call(app, 'POST', '/api/ai/rewrite', julya, { text: 'oi tudo bem vc quer marca', mode: 'corrigir' });
    expect(res.statusCode).toBe(200);
    expect(calls[0]!.system).toContain('Corrija ortografia');
    expect(calls[0]!.prompt).toContain('oi tudo bem vc quer marca');
  });

  it('quando o robô não entende, a IA responde pela base; se não souber ("EQUIPE"), segue o fluxo normal', async () => {
    let answer = 'Aceitamos Pix e cartão 💳';
    const ai: AiClient = { complete: async () => answer };
    const { admin } = await setup(ai);
    await call(app, 'PUT', '/api/ai/settings', admin, { ...DEFAULT_AI_SETTINGS, enabled: true, autoReply: true });
    await call(app, 'PUT', '/api/chatbot/settings', admin, { ...DEFAULT_CHATBOT_SETTINGS, enabled: true, onOutsideHours: false });
    const says = (text: string, id: string) =>
      app.inject({
        method: 'POST',
        url: '/api/whatsapp/webhook/segredo-de-teste',
        payload: [{ kind: 'message', phone: '5532977770000', contactName: 'Duda', providerMessageId: id, text }],
      });
    await says('Oi', 'R1'); // conversa nova: menu
    await says('vocês aceitam cartão?', 'R2');
    expect(sim().at(-1)!.text).toBe('Aceitamos Pix e cartão 💳\n\n_Responda "menu" para ver as opções._');
    answer = 'EQUIPE';
    await says('quero falar do meu caso', 'R3');
    expect(sim().at(-1)!.text).toContain('Não entendi');
  });
});
