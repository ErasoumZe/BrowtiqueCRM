import { nextRepeat, type Funnel, type QueuedMessage } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../src/context';
import type { Db } from '../src/db/db';
import { plan, sendNext } from '../src/modules/automations/automations.service';
import type { createSimulatorProvider } from '../src/modules/whatsapp/provider';
import { call, loginAs, makeTestApp, seedUser, testConfig } from './helpers';

// Segunda 07/12/2026; o atendimento é na terça 08/12 às 10:00 (horário de São Paulo, UTC-3).
const TUESDAY = '2026-12-08';
const at = (spDate: string, spTime: string) => new Date(`${spDate}T${spTime}:00-03:00`);

let app: FastifyInstance;
let db: Db;
let sim: ReturnType<typeof createSimulatorProvider>;
let ctx: Ctx;
let admin: string;
let julya: string;
let anaId: string;
let designId: string;
let yaraId: string;

beforeEach(async () => {
  const made = await makeTestApp();
  ({ app, db } = made);
  sim = made.whatsapp;
  ctx = { db, config: testConfig, storage: made.storage, whatsapp: made.whatsapp, events: made.events, ai: null, mailer: null };
  await seedUser(db, { name: 'Loren', email: 'loren@browtique.test', role: 'admin' });
  await seedUser(db, { name: 'Julya', email: 'julya@browtique.test', screens: ['whatsapp'] });
  admin = await loginAs(app, 'loren@browtique.test');
  julya = await loginAs(app, 'julya@browtique.test');
  designId = (await call(app, 'POST', '/api/services', admin, { name: 'Design', durationMin: 40, priceCents: 6000 })).json().id;
  yaraId = (await call(app, 'POST', '/api/professionals', admin, { name: 'Yara Lima', serviceIds: [designId] })).json().id;
  for (const weekday of [1, 2, 3]) await call(app, 'PUT', '/api/hours/studio', admin, [{ weekday, start: '08:00', end: '19:00' }]);
  await call(app, 'PUT', '/api/hours/studio', admin, [1, 2, 3].map((weekday) => ({ weekday, start: '08:00', end: '19:00' })));
  await call(app, 'PUT', `/api/professionals/${yaraId}/hours`, admin, [1, 2, 3].map((weekday) => ({ weekday, start: '08:00', end: '18:00' })));
  anaId = (await call(app, 'POST', '/api/clients', admin, { name: 'Ana Souza', phone: '32991181088', birthDate: '1990-12-07' })).json().id;
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function settings(patch: Record<string, unknown>) {
  const current = (await call(app, 'GET', '/api/automations/settings', admin)).json();
  const res = await call(app, 'PUT', '/api/automations/settings', admin, { ...current, minGapSeconds: 0, maxGapSeconds: 0, ...patch });
  expect(res.statusCode).toBe(200);
}
const book = async () =>
  (await call(app, 'POST', '/api/appointments', admin, { clientId: anaId, professionalId: yaraId, serviceId: designId, date: TUESDAY, time: '10:00' })).json()
    .id as string;
const queue = async (status = 'pendente') => (await call(app, 'GET', `/api/automations/queue?status=${status}`, admin)).json() as QueuedMessage[];
// A resposta chega logo depois do lembrete: o envio fica com a hora de agora (os testes usam datas fixas de dezembro).
const clientSays = async (text: string, id = `IN-${Math.random()}`) => {
  await db.query(`UPDATE automation_queue SET sent_at = now() WHERE status = 'enviada' AND kind = 'confirmacao'`);
  return app.inject({
    method: 'POST',
    url: '/api/whatsapp/webhook/segredo-de-teste',
    payload: [{ kind: 'message', phone: '5532991181088', contactName: 'Ana', providerMessageId: id, text }],
  });
};

describe('configuração', () => {
  it('começa tudo desligado e só a admin mexe', async () => {
    const s = (await call(app, 'GET', '/api/automations/settings', admin)).json();
    expect(s).toMatchObject({ paused: false, confirmation: { enabled: false }, birthday: { enabled: false } });
    expect((await call(app, 'GET', '/api/automations/settings', julya)).statusCode).toBe(403);
    expect(await plan(ctx, at('2026-12-07', '10:00'))).toBe(0);
  });
});

describe('mensagem ao agendar', () => {
  it('cliente nova recebe as políticas; quem já veio recebe o lembrete do próximo horário (e na véspera, o lembrete)', async () => {
    await settings({ booking: { enabled: true }, confirmation: { enabled: true, sendAt: '10:00' } });
    const first = await book();
    // Tudo acontece na segunda 07/12 às 10:00 (a cliente foi cadastrada e marcou nessa hora).
    const now = at('2026-12-07', '10:00');
    const pin = () => db.query('UPDATE appointments SET created_at = $1 WHERE created_at > $1', [now.toISOString()]);
    await db.query('UPDATE clients SET created_at = $1', [now.toISOString()]);
    await pin();
    expect(await plan(ctx, now)).toBeGreaterThanOrEqual(1);
    expect(await sendNext(ctx, now)).toBe('enviada');
    const policies = sim.sent.at(-1)!.text!;
    expect(policies).toMatch(/^Ana, seu horário está confirmado para dia \(Terça\) 8 de Dezembro às 10:00 com a profissional Yara\. 💖/);
    expect(policies).toContain('Políticas de Atendimento 🚨');
    expect(policies).toContain('Nosso endereço: Rua Halfeld 525 loja 116');
    expect(await plan(ctx, now)).toBe(0); // não repete

    // Ana já tem um horário antes: o próximo é "retorno".
    await db.query(`UPDATE appointments SET status = 'atendido' WHERE id = $1`, [first]);
    const next = (
      await call(app, 'POST', '/api/appointments', admin, { clientId: anaId, professionalId: yaraId, serviceId: designId, date: '2026-12-09', time: '14:00' })
    ).json().id as string;
    await pin();
    await plan(ctx, now);
    await db.query(`UPDATE automation_queue SET status = 'cancelada' WHERE kind = 'confirmacao'`);
    // O envio anterior ficou com a hora real do banco; volta para antes do "agora" do teste.
    await db.query(`UPDATE automation_queue SET sent_at = $1 WHERE sent_at IS NOT NULL`, [at('2026-12-07', '09:00').toISOString()]);
    expect(await sendNext(ctx, now)).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toMatch(/^⏰ Próximo agendamento dia \(Quarta\) 9 de Dezembro às 14:00 com a profissional Yara\nServiço: Design\n/);

    // Na véspera do retorno: lembrete (e não o texto de primeiro atendimento).
    const eve = at('2026-12-08', '10:00');
    await plan(ctx, eve);
    expect((await queue()).some((q) => q.kind === 'confirmacao')).toBe(true);
    expect(await sendNext(ctx, eve)).toBe('enviada');
    // Texto próprio do lembrete: não repete o "Próximo agendamento" que ela já recebeu ao marcar.
    expect(sim.sent.at(-2)!.text).toContain('Olá Ana 💖 Passando pra te lembrar que dia (Amanhã) 9 de Dezembro às 14:00 vc tem um encontro marcado com a profissional Yara.');
    expect(sim.sent.at(-2)!.text).not.toContain('Próximo agendamento');
    expect(next).toBeTruthy();
  });

  it('desligada não manda nada ao marcar', async () => {
    await settings({});
    await book();
    expect(await plan(ctx, new Date())).toBe(0);
  });
});

describe('confirmação de horário', () => {
  it('na véspera manda com serviço, dia, hora e profissional; "1" confirma na agenda', async () => {
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    const apptId = await book();
    const now = at('2026-12-07', '10:00');
    expect(await plan(ctx, now)).toBe(1);
    expect(await plan(ctx, now)).toBe(0); // não duplica
    expect(await sendNext(ctx, now)).toBe('enviada');
    // Ana é cliente nova: recebe o texto de primeiro atendimento, com o valor…
    const sent = sim.sent.at(-2)!.text!;
    // …e logo depois a pergunta com as opções para tocar (enquete/botões).
    expect(sim.sent.at(-1)!.text).toBe('[escolha] Podemos confirmar o seu horário? | Sim, confirmo ✅ / Não, quero remarcar');
    expect(sent).toContain('Olá Ana 💖 Passando pra te lembrar que dia (Amanhã) 8 de Dezembro às 10:00 vc tem um encontro marcado com a profissional Yara.');
    expect(sent).toContain('Serviço: Design\nValor: R$ 60,00');
    expect(sent).toContain('Podemos confirmar?');

    await clientSays('1');
    const appt = (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, admin)).json();
    expect(appt.find((a: { id: string }) => a.id === apptId).status).toBe('confirmado');
    expect(sim.sent.at(-1)!.text).toBe('Perfeito, Ana! Horário confirmado ✅ Até lá!');
    const hist = (await call(app, 'GET', `/api/appointments/${apptId}/status-history`, admin)).json();
    expect(hist.at(-1)).toMatchObject({ status: 'confirmado', source: 'cliente', by: null });
    expect((await queue('historico'))[0]).toMatchObject({ kind: 'confirmacao', status: 'enviada', note: 'A cliente confirmou' });
  });

  it('"2" deixa aviso para a equipe; o aviso some quando alguém responde', async () => {
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    await book();
    const now = at('2026-12-07', '10:00');
    await plan(ctx, now);
    await sendNext(ctx, now);
    await clientSays('Preciso remarcar');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    expect(conv.attention.text).toBe('Pediu para remarcar o Design de 08/12 às 10:00.');
    expect(sim.sent.at(-1)!.text).toBe('Tudo bem, Ana! 💕 Vamos passar o seu atendimento para a nossa equipe e já já agendamos um novo horário para você.');

    await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/messages`, julya, { text: 'Oi Ana! Que dia fica bom?' });
    expect((await call(app, 'GET', `/api/whatsapp/conversations/${conv.id}`, julya)).json().attention).toBeNull();
  });

  it('tocar nas opções: "Sim, confirmo" confirma; "Não, quero remarcar" avisa a equipe e não muda o horário', async () => {
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    const apptId = await book();
    const now = at('2026-12-07', '10:00');
    await plan(ctx, now);
    await sendNext(ctx, now);
    await clientSays('Não, quero remarcar');
    const status = async () =>
      (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, admin)).json().find((a: { id: string }) => a.id === apptId).status;
    expect(await status()).toBe('agendado');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    expect(conv.attention.text).toContain('Pediu para remarcar');

    // Num outro lembrete, tocar em "Sim, confirmo ✅" confirma.
    await db.query(`UPDATE automation_queue SET awaiting_reply = true WHERE kind = 'confirmacao'`);
    await clientSays('Sim, confirmo ✅');
    expect(await status()).toBe('confirmado');
  });

  it('sem os botões, vai só o lembrete', async () => {
    await settings({ confirmation: { enabled: true, sendAt: '10:00', buttons: false } });
    await book();
    const now = at('2026-12-07', '10:00');
    await plan(ctx, now);
    await sendNext(ctx, now);
    expect(sim.sent.some((m) => m.text.startsWith('[escolha]'))).toBe(false);
  });

  it('horário cancelado antes do envio não recebe confirmação', async () => {
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    const apptId = await book();
    await plan(ctx, at('2026-12-07', '09:00'));
    await call(app, 'PATCH', `/api/appointments/${apptId}`, admin, { status: 'cancelado' });
    expect(await sendNext(ctx, at('2026-12-07', '10:00'))).toBe('cancelada');
    expect(sim.sent).toHaveLength(0);
  });
});

describe('limites de envio', () => {
  it('respeita horário, pausa e teto do dia', async () => {
    await settings({ birthday: { enabled: true, sendAt: '09:00' }, windowStart: '08:00', windowEnd: '20:00' });
    await plan(ctx, at('2026-12-07', '07:00'));
    expect(await sendNext(ctx, at('2026-12-07', '07:30'))).toBeNull(); // antes do horário marcado
    expect(await sendNext(ctx, at('2026-12-07', '21:00'))).toBeNull(); // fora da janela

    await settings({ paused: true, birthday: { enabled: true, sendAt: '09:00' } });
    expect(await sendNext(ctx, at('2026-12-07', '10:00'))).toBeNull();

    await settings({ paused: false, dailyLimit: 1, birthday: { enabled: true, sendAt: '09:00' } });
    expect(await sendNext(ctx, at('2026-12-07', '10:00'))).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toContain('Oii Ana!! Tudo bem? Hoje é o seu aniversário');
  });

  it('respeita o intervalo entre mensagens', async () => {
    await settings({ birthday: { enabled: true, sendAt: '09:00' } });
    await call(app, 'POST', '/api/clients', admin, { name: 'Bia Lima', phone: '32988887777', birthDate: '1995-12-07' });
    await plan(ctx, at('2026-12-07', '09:00'));
    const current = (await call(app, 'GET', '/api/automations/settings', admin)).json();
    await call(app, 'PUT', '/api/automations/settings', admin, { ...current, minGapSeconds: 60, maxGapSeconds: 60 });
    const t0 = at('2026-12-07', '10:00');
    expect(await sendNext(ctx, t0)).toBe('enviada');
    expect(await sendNext(ctx, new Date(t0.getTime() + 30_000))).toBeNull();
  });
});

describe('pós-atendimento e follow-up', () => {
  it('pós-atendimento X dias depois, só para o serviço da regra', async () => {
    const rules = await call(app, 'POST', '/api/automations/aftercare', admin, {
      name: 'Cuidados pós design',
      daysAfter: 1,
      serviceId: designId,
      sendAt: '10:00',
      text: 'Oi #primeiroNome! Como ficou seu #servico? Evite molhar hoje 😉',
    });
    expect(rules.json()).toEqual([expect.objectContaining({ name: 'Cuidados pós design', serviceName: 'Design' })]);
    await book();
    const now = at('2026-12-09', '10:00');
    expect(await plan(ctx, now)).toBe(1);
    expect(await sendNext(ctx, now)).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toBe('Oi Ana! Como ficou seu Design? Evite molhar hoje 😉');
  });

  it('follow-up: parado na etapa sem resposta manda e move o cartão; se a cliente responder antes, cancela', async () => {
    // Usa o relógio de verdade: abre a janela o dia todo para o teste não depender da hora em que roda.
    await settings({ windowStart: '00:00', windowEnd: '23:59' });
    const [f] = (await call(app, 'GET', '/api/funnels', admin)).json() as Funnel[];
    const orc = f!.stages.find((s) => s.name === 'Orçamento enviado')!;
    const fu1 = f!.stages.find((s) => s.name === '1º follow-up')!;
    await seedUser(db, { name: 'Funil', email: 'funil@browtique.test', screens: ['funil'] });
    const funil = await loginAs(app, 'funil@browtique.test');
    const deal = (await call(app, 'POST', `/api/funnels/${f!.id}/deals`, funil, { phone: '32991181088', stageId: orc.id })).json();
    await db.query(`UPDATE deals SET stage_entered_at = now() - interval '50 hours' WHERE id = $1`, [deal.id]);
    await call(app, 'POST', '/api/automations/followups', admin, {
      stageId: orc.id,
      afterHours: 48,
      moveToStageId: fu1.id,
      text: 'Oi #primeiroNome! Conseguiu ver o orçamento? 💕',
    });
    const now = new Date();
    expect(await plan(ctx, now)).toBe(1);
    expect(await sendNext(ctx, now)).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toBe('Oi Ana! Conseguiu ver o orçamento? 💕');
    const moved = (await call(app, 'GET', `/api/deals/${deal.id}`, funil)).json();
    expect(moved.stageId).toBe(fu1.id);
    const history = (await call(app, 'GET', `/api/deals/${deal.id}/history`, funil)).json();
    expect(history[0]).toMatchObject({ toStage: '1º follow-up', reason: 'automacao' });

    // Outro cartão: a cliente responde entre o planejamento e o envio.
    await call(app, 'POST', `/api/deals/${deal.id}/move`, funil, { stageId: orc.id });
    await db.query(`UPDATE deals SET stage_entered_at = now() - interval '50 hours' WHERE id = $1`, [deal.id]);
    expect(await plan(ctx, now)).toBe(1);
    await clientSays('Vi sim! Quero marcar');
    expect(await sendNext(ctx, new Date())).toBe('cancelada');
    expect((await queue('historico'))[0]).toMatchObject({ status: 'cancelada', note: 'A cliente respondeu antes' });
  });
});

describe('mensagem agendada pela equipe', () => {
  it('sai na hora marcada; a equipe cancela as suas, mas não as automáticas', async () => {
    await clientSays('Oi');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    const due = new Date(Date.now() + 3600_000);
    const created = await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/scheduled`, julya, {
      dueAt: due.toISOString(),
      text: 'Lembrete: amanhã tem promoção 💕',
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ kind: 'agendada', createdBy: 'Julya' });
    expect(await sendNext(ctx, new Date())).toBeNull();
    expect(await sendNext(ctx, new Date(due.getTime() + 1000))).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toBe('Lembrete: amanhã tem promoção 💕');

    const past = await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/scheduled`, julya, { dueAt: '2020-01-01T10:00:00Z', text: 'x' });
    expect(past.statusCode).toBe(400);

    const another = (
      await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/scheduled`, julya, { dueAt: due.toISOString(), text: 'Outra' })
    ).json();
    expect((await call(app, 'POST', `/api/automations/queue/${another.id}/cancel`, julya, {})).statusCode).toBe(200);

    await settings({ birthday: { enabled: true, sendAt: '09:00' } });
    await plan(ctx, at('2026-12-07', '09:00'));
    const auto = (await queue()).find((q) => q.kind === 'aniversario')!;
    expect((await call(app, 'POST', `/api/automations/queue/${auto.id}/cancel`, julya, {})).statusCode).toBe(403);
  });
});

describe('mensagem agendada que se repete', () => {
  it('toda semana: ao enviar, a próxima já fica na fila para 7 dias depois', async () => {
    await clientSays('Oi');
    const [conv] = (await call(app, 'GET', '/api/whatsapp/conversations', julya)).json();
    const due = new Date(Date.now() + 3600_000);
    const created = (
      await call(app, 'POST', `/api/whatsapp/conversations/${conv.id}/scheduled`, julya, { dueAt: due.toISOString(), text: 'Bom dia! 💕', repeat: 'semanal' })
    ).json();
    expect(created.repeat).toBe('semanal');
    expect(await sendNext(ctx, new Date(due.getTime() + 1000))).toBe('enviada');
    const pending = (await queue()).filter((q) => q.kind === 'agendada');
    expect(pending).toHaveLength(1);
    expect(new Date(pending[0]!.dueAt).getTime() - due.getTime()).toBe(7 * 86_400_000);
    expect(pending[0]).toMatchObject({ repeat: 'semanal', preview: 'Bom dia! 💕' });
  });

  it('todo mês no dia 31 cai no último dia dos meses curtos', () => {
    expect(nextRepeat(new Date('2026-01-31T13:00:00Z'), 'mensal')!.toISOString()).toBe('2026-02-28T13:00:00.000Z');
    expect(nextRepeat(new Date('2026-12-07T13:00:00Z'), 'anual')!.toISOString()).toBe('2027-12-07T13:00:00.000Z');
    expect(nextRepeat(new Date(), 'nunca')).toBeNull();
  });
});

describe('mensagens prontas da agenda', () => {
  it('devolve confirmação, lembrete, horários do dia, aniversário e inativa já preenchidos', async () => {
    const apptId = await book();
    const res = await call(app, 'GET', `/api/appointments/${apptId}/messages`, admin);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ phone: '+5532991181088', clientName: 'Ana Souza' });
    const byKey = Object.fromEntries(body.messages.map((m: { key: string; text: string }) => [m.key, m.text]));
    expect(Object.keys(byKey)).toEqual(['confirmacao', 'lembrete', 'dia', 'retorno', 'aniversario', 'inativa']);
    expect(byKey.confirmacao).toContain('Ana, seu horário está confirmado para dia (Terça) 8 de Dezembro às 10:00 com a profissional Yara');
    expect(byKey.dia).toContain('• 10:00 – Design com a Yara');
    expect(byKey.aniversario).toContain('Oii Ana!!');
    expect(byKey.inativa).toContain('Aqui é a Loren da Browtique');
    expect((await call(app, 'GET', `/api/appointments/${apptId}/messages`, julya)).statusCode).toBe(403);
  });
});

describe('lembrete de visita com vários serviços', () => {
  it('um lembrete só, com todos os serviços; "Sim" confirma o bloco inteiro', async () => {
    const buco = (await call(app, 'POST', '/api/services', admin, { name: 'Buço', durationMin: 15, priceCents: 2000 })).json().id;
    await call(app, 'PATCH', `/api/professionals/${yaraId}`, admin, { serviceIds: [designId, buco] });
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    const res = await call(app, 'POST', '/api/appointments', admin, {
      clientId: anaId, professionalId: yaraId, serviceId: designId, date: TUESDAY, time: '10:00', extraServices: [{ serviceId: buco }],
    });
    expect(res.statusCode).toBe(201);
    const now = at('2026-12-07', '10:00');
    expect(await plan(ctx, now)).toBe(1);
    expect(await sendNext(ctx, now)).toBe('enviada');
    expect(await sendNext(ctx, now)).not.toBe('enviada');
    const lembrete = sim.sent.at(-2)!.text;
    expect(lembrete).toContain('Design + Buço');
    expect(lembrete).toContain('R$ 80,00');
    expect(sim.sent.filter((m) => m.text.startsWith('[escolha]'))).toHaveLength(1);

    await clientSays('Sim, confirmo ✅');
    const dia = (await call(app, 'GET', `/api/appointments?from=${TUESDAY}&to=${TUESDAY}`, admin)).json();
    expect(dia.map((a: { status: string }) => a.status)).toEqual(['confirmado', 'confirmado']);
  });
});

describe('pedir confirmação agora', () => {
  it('manda o lembrete com Sim/Não na hora; o voto confirma; não repete o da véspera', async () => {
    const apptId = await book();
    // O pedido vale só para horário que ainda vai acontecer (os testes usam datas fixas de dezembro).
    await db.query(`UPDATE appointments SET starts_at = now() + interval '1 day', ends_at = now() + interval '1 day 40 minutes' WHERE id = $1`, [apptId]);
    const res = await call(app, 'POST', `/api/appointments/${apptId}/request-confirmation`, admin);
    expect(res.json()).toEqual({ ok: true, queued: true });
    const now = at('2026-12-07', '11:00');
    // O pedido entra na fila para "agora" (hora real); no teste, o relógio é o de 07/12.
    await db.query('UPDATE automation_queue SET due_at = $1', [now.toISOString()]);
    expect(await sendNext(ctx, now)).toBe('enviada');
    expect(sim.sent.at(-1)!.text).toContain('[escolha]');
    // O lembrete da véspera não sai de novo (mesma chave).
    await settings({ confirmation: { enabled: true, sendAt: '10:00' } });
    expect(await plan(ctx, now)).toBe(0);
    await clientSays('Sim, confirmo ✅');
    expect((await db.query<{ status: string }>('SELECT status FROM appointments WHERE id = $1', [apptId])).rows[0]!.status).toBe('confirmado');
    // Já confirmado: não pede de novo.
    expect((await call(app, 'POST', `/api/appointments/${apptId}/request-confirmation`, admin)).statusCode).toBe(400);
  });
});

describe('mensagem de aniversário à mão', () => {
  it('monta o texto de Automações com o nome da cliente, mesmo com o envio automático desligado', async () => {
    const res = await call(app, 'GET', `/api/clients/${anaId}/birthday-message`, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json().text).toContain('Oii Ana!! Tudo bem? Hoje é o seu aniversário');
    expect(res.json().phone).toMatch(/^\+55/);
    const missing = await call(app, 'GET', '/api/clients/00000000-0000-4000-8000-000000000000/birthday-message', admin);
    expect(missing.statusCode).toBe(404);
  });
});

describe('mensagens por profissional', () => {
  it('profissional fora da lista não recebe lembrete nem mensagem ao agendar; na lista, recebe', async () => {
    const other = (await call(app, 'POST', '/api/professionals', admin, { name: 'Elisangela', serviceIds: [designId] })).json().id as string;
    // Lembrete e mensagem ao agendar só para a Elisangela: a Yara manda os dela à mão.
    await settings({ confirmation: { enabled: true, sendAt: '10:00', professionalIds: [other] }, booking: { enabled: true, professionalIds: [other] } });
    await book();
    expect(await plan(ctx, at('2026-12-07', '10:00'))).toBe(0);
    // Agora "todas as profissionais" (null): a Yara volta a receber o lembrete.
    await settings({ confirmation: { enabled: true, sendAt: '10:00', professionalIds: null }, booking: { enabled: false, professionalIds: null } });
    expect(await plan(ctx, at('2026-12-07', '10:00'))).toBe(1);
    expect((await queue())[0]!.kind).toBe('confirmacao');
  });

  it('pós-atendimento guarda e respeita as profissionais escolhidas', async () => {
    const res = await call(app, 'POST', '/api/automations/aftercare', admin, {
      name: 'Cuidados', daysAfter: 0, sendAt: '10:00', text: 'Oi #primeiroNome!', professionalIds: [],
    });
    expect(res.statusCode).toBe(201);
    const rules = (await call(app, 'GET', '/api/automations/aftercare', admin)).json();
    expect(rules[0].professionalIds).toEqual([]);
    await book();
    expect(await plan(ctx, at(TUESDAY, '12:00'))).toBe(0);
  });
});
