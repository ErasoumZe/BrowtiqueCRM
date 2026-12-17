import type { Ctx } from '../../context';
import { listRetornos } from '../clients/clients.repo';
import { notify } from './notifications.service';
import { remindWaitingClients } from '../chatbot/chatbot.service';

// Avisos que dependem do relógio: cliente esperando no WhatsApp, WhatsApp caiu, resumos da manhã e da noite.
// Rodam a cada minuto; o dedupeKey (por dia, por mensagem…) garante que cada aviso sai uma vez só.

const WAIT_MINUTES = 10;
const MORNING = '08:00';
const EVENING = '20:00';

const spNow = (now: Date) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}`, weekday: get('weekday') };
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Clientes esperando resposta há mais de 10 min (última mensagem da conversa é dela). */
export async function checkWaiting(ctx: Ctx, now = new Date()): Promise<void> {
  const { rows } = await ctx.db.query<{ id: string; name: string | null; phone: string; assigned: string | null; msg_id: string; minutes: number }>(
    `SELECT cv.id, cv.contact_name AS name, cv.phone, cv.assigned_user_id AS assigned, last.id AS msg_id,
            floor(extract(epoch FROM ($1::timestamptz - last.created_at)) / 60)::int AS minutes
       FROM conversations cv
       JOIN LATERAL (SELECT m.id, m.direction, m.created_at FROM messages m
                      WHERE m.conversation_id = cv.id ORDER BY m.created_at DESC LIMIT 1) last ON true
      WHERE cv.status = 'aberta' AND last.direction = 'in' AND NOT cv.is_group
        AND last.created_at < $1::timestamptz - make_interval(mins => $2)
        AND last.created_at > $1::timestamptz - interval '12 hours'`,
    [now.toISOString(), WAIT_MINUTES],
  );
  for (const r of rows) {
    await notify(
      ctx.db,
      {
        kind: 'whatsapp_espera',
        title: 'Cliente esperando resposta',
        body: `${r.name || r.phone} está esperando há ${r.minutes} min no WhatsApp.`,
        link: `/whatsapp/${r.id}`,
        dedupeKey: `espera:${r.msg_id}`,
      },
      r.assigned ? { users: [r.assigned] } : { screen: 'whatsapp' },
    );
  }
}

let lastConnected: boolean | null = null;
/** WhatsApp caiu (estava conectado e deixou de estar). */
export async function checkConnection(ctx: Ctx, now = new Date()): Promise<void> {
  const { connected, detail } = await ctx.whatsapp.status().catch(() => ({ connected: false, detail: 'Sem resposta do WhatsApp.' }));
  if (lastConnected === true && !connected) {
    await notify(
      ctx.db,
      {
        kind: 'whatsapp_desconectado',
        title: 'WhatsApp desconectado',
        body: `${detail} Nada automático sai até reconectar (WhatsApp › Celular).`,
        link: '/whatsapp',
        dedupeKey: `desconectado:${now.toISOString().slice(0, 13)}`,
      },
      { admins: true },
    );
  }
  lastConnected = connected;
}

/** Resumos do dia: manhã (08:00) e noite (20:00). */
export async function dailySummaries(ctx: Ctx, now = new Date()): Promise<void> {
  const { db } = ctx;
  const { date, time, weekday } = spNow(now);

  if (time >= MORNING) {
    // Horários de hoje ainda sem confirmação: cada profissional recebe os dela; a agenda toda vai para quem cuida da agenda.
    const { rows } = await db.query<{ professional_id: string; n: number }>(
      `SELECT professional_id, count(*)::int AS n FROM appointments
        WHERE status = 'agendado' AND (starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date GROUP BY professional_id`,
      [date],
    );
    const total = rows.reduce((s, r) => s + r.n, 0);
    for (const r of rows) {
      await notify(db, { kind: 'hoje_sem_confirmacao', title: 'Horários de hoje sem confirmação', body: `Você tem ${plural(r.n, 'horário', 'horários')} hoje ainda sem confirmação.`, link: '/agenda', dedupeKey: `manha:${date}` }, { professionalId: r.professional_id });
    }
    if (total) {
      await notify(db, { kind: 'hoje_sem_confirmacao', title: 'Horários de hoje sem confirmação', body: `${plural(total, 'horário', 'horários')} de hoje ainda sem confirmação.`, link: '/agenda', dedupeKey: `manha:${date}` }, { screen: 'agenda' });
    }

    // Aniversariantes de hoje (a mensagem agora é mandada à mão).
    const { rows: aniv } = await db.query<{ name: string }>(
      `SELECT name FROM clients WHERE anonymized_at IS NULL AND birth_date IS NOT NULL
          AND to_char(birth_date, 'MM-DD') = to_char($1::date, 'MM-DD') ORDER BY name`,
      [date],
    );
    if (aniv.length) {
      await notify(db, {
        kind: 'aniversario',
        title: aniv.length === 1 ? 'Aniversariante de hoje 🎂' : 'Aniversariantes de hoje 🎂',
        body: `${aniv.slice(0, 3).map((a) => a.name.split(' ')[0]).join(', ')}${aniv.length > 3 ? ` e mais ${aniv.length - 3}` : ''}. Mande os parabéns pelo WhatsApp.`,
        link: '/clientes?aba=aniversariantes',
        dedupeKey: `aniv:${date}`,
      }, { screen: 'clientes' });
    }

    // Cobranças Pix em aberto há mais de 3 dias.
    const { rows: pix } = await db.query<{ id: string; conversation_id: string | null; created_by: string | null; amount_cents: number; description: string }>(
      `SELECT id, conversation_id, created_by, amount_cents, description FROM charges
        WHERE status = 'pendente' AND created_at < $1::timestamptz - interval '3 days'`,
      [now.toISOString()],
    );
    for (const c of pix) {
      await notify(db, {
        kind: 'pix_aberto',
        title: 'Cobrança Pix em aberto',
        body: `${(c.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} · ${c.description} · sem pagamento há mais de 3 dias.`,
        link: c.conversation_id ? `/whatsapp/${c.conversation_id}` : '/caixa',
        dedupeKey: `pix:${c.id}`,
      }, c.created_by ? { users: [c.created_by] } : { screen: 'financeiro' });
    }

    // Segunda-feira: clientes na hora do retorno.
    if (weekday === 'Mon') {
      const retornos = await listRetornos(db);
      if (retornos.length) {
        await notify(db, { kind: 'retornos', title: 'Clientes na hora do retorno', body: `${plural(retornos.length, 'cliente está', 'clientes estão')} na hora de voltar e ainda não marcaram.`, link: '/clientes?aba=retornos', dedupeKey: `retornos:${date}` }, { screen: 'clientes' });
      }
    }
  }

  if (time >= EVENING) {
    // Dia para fechar: horários que já acabaram e continuam Agendado/Confirmado.
    const { rows } = await db.query<{ professional_id: string; n: number }>(
      `SELECT professional_id, count(*)::int AS n FROM appointments
        WHERE status IN ('agendado', 'confirmado') AND ends_at < $2::timestamptz
          AND (starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date GROUP BY professional_id`,
      [date, now.toISOString()],
    );
    const total = rows.reduce((s, r) => s + r.n, 0);
    for (const r of rows) {
      await notify(db, { kind: 'fechar_dia', title: 'Dia para fechar', body: `${plural(r.n, 'horário seu de hoje está', 'horários seus de hoje estão')} sem Atendido ou Faltou.`, link: '/agenda', dedupeKey: `fechar:${date}` }, { professionalId: r.professional_id });
    }
    if (total) {
      await notify(db, { kind: 'fechar_dia', title: 'Dia para fechar', body: `${plural(total, 'horário de hoje já passou', 'horários de hoje já passaram')} e ainda sem Atendido ou Faltou.`, link: '/agenda', dedupeKey: `fechar:${date}` }, { admins: true });
    }

    // Atendidos de hoje sem pagamento registrado.
    const { rows: unpaid } = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM appointments a JOIN services s ON s.id = a.service_id
        WHERE a.status = 'atendido' AND (a.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = $1::date
          AND round(s.price_cents * (100 - a.discount_pct) / 100.0) > COALESCE((SELECT sum(p.amount_cents) FROM payments p WHERE p.appointment_id = a.id), 0)`,
      [date],
    );
    if (unpaid[0]?.n) {
      await notify(db, { kind: 'sem_pagamento', title: 'Atendido sem pagamento', body: `${plural(unpaid[0].n, 'atendimento de hoje está', 'atendimentos de hoje estão')} sem pagamento registrado.`, link: '/caixa', dedupeKey: `pagto:${date}` }, { screen: 'financeiro' });
    }
  }
}

export async function tick(ctx: Ctx, now = new Date()): Promise<void> {
  await checkWaiting(ctx, now);
  await remindWaitingClients(ctx, now).catch(() => {});
  await checkConnection(ctx, now);
  await dailySummaries(ctx, now);
}

/** Só para os testes: esquece o último estado da conexão. */
export function resetConnectionMemory(): void {
  lastConnected = null;
}
