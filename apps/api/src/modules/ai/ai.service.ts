import { aiSettingsSchema, DEFAULT_AI_SETTINGS, formatCents, utcToSp, type AiSettings, type AiStatus } from '@browtique/shared';
import type { Ctx } from '../../context';
import type { Db } from '../../db/db';
import { AppError } from '../../http/errors';
import { writeAudit } from '../audit/audit.repo';
import { listServices } from '../catalog/catalog.repo';

const SETTINGS_KEY = 'ai';

export async function getAiSettings(db: Db): Promise<AiSettings> {
  const { rows } = await db.query<{ value: unknown }>('SELECT value FROM settings WHERE key = $1', [SETTINGS_KEY]);
  if (!rows[0]) return DEFAULT_AI_SETTINGS;
  const parsed = aiSettingsSchema.safeParse(rows[0].value);
  return parsed.success ? parsed.data : DEFAULT_AI_SETTINGS;
}

export async function saveAiSettings(db: Db, actorId: string, input: AiSettings): Promise<AiSettings> {
  await db.query(
    `INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [SETTINGS_KEY, JSON.stringify(input), actorId],
  );
  await writeAudit(db, { actorUserId: actorId, action: 'ai.settings_updated', details: { enabled: input.enabled } });
  return input;
}

export async function aiStatus(ctx: Ctx): Promise<AiStatus> {
  return { configured: Boolean(ctx.ai), enabled: (await getAiSettings(ctx.db)).enabled };
}

/** Instruções fixas: só mudam quando a admin edita a base de conhecimento (ficam no cache da IA). */
function systemPrompt(s: AiSettings, task: string): string {
  return `Você trabalha com a equipe de atendimento da Browtique, um studio de sobrancelhas e estética, pelo WhatsApp.

${task}

Regras:
- Use só o que está na base de conhecimento, nos dados do sistema e na conversa. Não invente preços, horários, promoções nem regras.
- Se faltar informação, diga que vai verificar ou faça uma pergunta à cliente, em vez de chutar.
- Nunca prometa horário: horários são marcados na agenda pela equipe ou pelo robô.
- Escreva em português do Brasil.

Jeito de escrever da equipe: ${s.tone}

<base_de_conhecimento>
${s.knowledgeBase || '(vazia)'}
</base_de_conhecimento>`;
}

const when = (d: Date) => {
  const sp = utcToSp(d);
  return `${sp.date.split('-').reverse().join('/')} ${sp.time}`;
};

/** Conversa (últimas mensagens) + dados do sistema sobre a cliente, em texto para a IA. */
async function conversationContext(db: Db, conversationId: string): Promise<string> {
  const { rows: conv } = await db.query<{ phone: string; contact_name: string | null }>('SELECT phone, contact_name FROM conversations WHERE id = $1', [
    conversationId,
  ]);
  if (!conv[0]) throw new AppError(404, 'not_found', 'Conversa não encontrada.');
  const { rows: client } = await db.query<{ id: string; name: string }>('SELECT id, name FROM clients WHERE phone = $1 AND anonymized_at IS NULL', [
    conv[0].phone,
  ]);
  const { rows: msgs } = await db.query<{ direction: string; type: string; body: string; created_at: Date }>(
    `SELECT direction, type, body, created_at FROM (
       SELECT direction, type, body, created_at FROM messages WHERE conversation_id = $1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 40
     ) m ORDER BY created_at`,
    [conversationId],
  );
  if (!msgs.length) throw new AppError(400, 'validation', 'Esta conversa ainda não tem mensagens.');

  const lines = msgs.map((m) => {
    const who = m.direction === 'in' ? 'Cliente' : 'Studio';
    const body = m.type === 'texto' ? m.body : `[${m.type}${m.body ? `: ${m.body}` : ''}]`;
    return `[${when(m.created_at)}] ${who}: ${body}`;
  });

  const parts = [`Nome no WhatsApp: ${conv[0].contact_name ?? '(sem nome)'}`];
  if (client[0]) {
    parts.push(`Cliente cadastrada: ${client[0].name}`);
    const { rows: appts } = await db.query<{ starts_at: Date; status: string; service: string; professional: string }>(
      `SELECT a.starts_at, a.status, s.name AS service, p.name AS professional FROM appointments a
         JOIN services s ON s.id = a.service_id JOIN professionals p ON p.id = a.professional_id
        WHERE a.client_id = $1 ORDER BY a.starts_at DESC LIMIT 5`,
      [client[0].id],
    );
    if (appts.length)
      parts.push(`Horários da cliente (mais recentes primeiro):\n${appts.map((a) => `- ${when(a.starts_at)} ${a.service} com ${a.professional} (${a.status})`).join('\n')}`);
  } else {
    parts.push('Ainda não é cliente cadastrada.');
  }
  const services = (await listServices(db)).filter((s) => s.active);
  if (services.length) parts.push(`Serviços e valores do sistema:\n${services.map((s) => `- ${s.name}: ${formatCents(s.priceCents)} (${s.durationMin} min)`).join('\n')}`);
  parts.push(`Agora: ${when(new Date())}`);

  return `<dados_do_sistema>\n${parts.join('\n\n')}\n</dados_do_sistema>\n\n<conversa>\n${lines.join('\n')}\n</conversa>`;
}

async function ready(ctx: Ctx): Promise<AiSettings> {
  if (!ctx.ai) throw new AppError(503, 'ai_off', 'A IA ainda não foi configurada no servidor (falta a chave da Anthropic).');
  const settings = await getAiSettings(ctx.db);
  if (!settings.enabled) throw new AppError(503, 'ai_off', 'A IA está desligada. A administradora liga em Robô › IA.');
  return settings;
}

/** Sugere a próxima mensagem do studio. A atendente revisa e envia (nada sai sozinho). */
export async function suggestReply(ctx: Ctx, userId: string, conversationId: string): Promise<{ text: string }> {
  const settings = await ready(ctx);
  const context = await conversationContext(ctx.db, conversationId);
  const text = await ctx.ai!.complete({
    system: systemPrompt(
      settings,
      'Sua tarefa: escrever a PRÓXIMA mensagem que a atendente vai mandar para a cliente, respondendo ao que ela perguntou por último. A atendente vai ler e editar antes de enviar.',
    ),
    prompt: `${context}\n\nEscreva só o texto da mensagem, pronto para enviar, sem aspas e sem explicações.`,
    maxTokens: 1500,
  });
  await writeAudit(ctx.db, { actorUserId: userId, action: 'ai.suggested', target: conversationId });
  return { text };
}

/** Resumo para quem vai assumir a conversa. */
export async function summarize(ctx: Ctx, userId: string, conversationId: string): Promise<{ text: string }> {
  const settings = await ready(ctx);
  const context = await conversationContext(ctx.db, conversationId);
  const text = await ctx.ai!.complete({
    system: systemPrompt(settings, 'Sua tarefa: resumir a conversa para uma colega da equipe que vai assumir o atendimento.'),
    prompt: `${context}\n\nResuma em até 5 tópicos curtos (comece cada um com "• "): o que a cliente quer, o que já foi combinado e o que falta fazer. Sem introdução.`,
    maxTokens: 1500,
  });
  await writeAudit(ctx.db, { actorUserId: userId, action: 'ai.summarized', target: conversationId });
  return { text };
}
