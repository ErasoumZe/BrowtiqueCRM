import { formatCents, maskForAi, mentionsHealth, WEEKDAY_NAMES, weekdayOf, type AiHints, type GuidedState } from '@browtique/shared';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { getAiSettings } from '../ai/ai.service';
import { listServices } from '../catalog/catalog.repo';

/**
 * Ajuda da IA na conversa guiada, com o mínimo de dados: só a última mensagem da cliente,
 * mascarada (sem telefone, e-mail ou link), sem histórico e sem o número dela.
 * Assunto de saúde nunca vai para a IA. Se a IA falhar, o robô segue pelas regras.
 */

const STEP_LABEL: Record<GuidedState, string> = {
  g_nome: 'o robô perguntou o nome da cliente',
  g_servico: 'o robô perguntou qual procedimento ela procura',
  g_cliente: 'o robô perguntou se ela já é cliente ou se é a primeira vez',
  g_periodo: 'o robô perguntou qual dia e período ficam melhor',
};

const hintsSchema = z.object({
  name: z.string().max(60).nullish(),
  serviceName: z.string().max(120).nullish(),
  returning: z.boolean().nullish(),
  weekday: z.number().int().min(0).max(6).nullish(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  period: z.enum(['manha', 'tarde', 'noite']).nullish(),
  anyDay: z.boolean().nullish(),
  wantsHuman: z.boolean().nullish(),
});

const parseJson = (text: string): unknown => {
  const raw = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/, '')
    .trim();
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** O que a IA entendeu de uma frase livre (só os campos que ela tem certeza). */
export async function aiHints(ctx: Ctx, step: GuidedState, text: string, services: { name: string }[], today: string): Promise<AiHints | null> {
  if (!ctx.ai || mentionsHealth(text)) return null;
  try {
    const out = await ctx.ai.complete({
      system: `Você ajuda o robô de atendimento de um studio de sobrancelhas e estética a entender UMA mensagem curta de uma cliente no WhatsApp. Não converse com a cliente.
Devolva só um objeto JSON com os campos que conseguir identificar com segurança; use null no que não souber. Nunca invente.
Campos: name (primeiro nome que a cliente disse ser o dela; cumprimentos como "tudo bem" não são nome), serviceName (exatamente um nome da lista de serviços), returning (true se já é cliente, false se é a primeira vez), weekday (0=domingo … 6=sábado), date (AAAA-MM-DD), period ("manha", "tarde" ou "noite"), anyDay (true se qualquer dia serve), wantsHuman (true se pediu para falar com uma pessoa).`,
      prompt: `Etapa: ${STEP_LABEL[step]}.
Hoje: ${today} (${WEEKDAY_NAMES[weekdayOf(today)]}).
Serviços: ${services.map((s) => s.name).join('; ') || '(nenhum)'}

Mensagem da cliente: """${maskForAi(text)}"""`,
      json: true,
      maxTokens: 2000,
    });
    const parsed = hintsSchema.safeParse(parseJson(out));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Pergunta solta no meio da conversa ("quanto custa?"): resposta curta pela base de conhecimento, ou null. */
export async function aiShortAnswer(ctx: Ctx, text: string): Promise<string | null> {
  if (!ctx.ai || mentionsHealth(text)) return null;
  try {
    const settings = await getAiSettings(ctx.db);
    const services = (await listServices(ctx.db)).filter((s) => s.active);
    const prices = services
      .map((s) => `- ${s.name}: ${s.priceCents > 0 ? formatCents(s.priceCents) : 'valor sob consulta (não informe preço)'} (${s.durationMin} min)`)
      .join('\n');
    const out = await ctx.ai.complete({
      system: `Você é o robô de atendimento da Browtique (studio de sobrancelhas e estética) no WhatsApp.
Responda a PERGUNTA da cliente em no máximo 2 frases curtas, usando só a base de conhecimento e a lista de serviços abaixo.
Se não souber com certeza, ou se ela quiser marcar, remarcar, cancelar, reclamar ou negociar, responda exatamente: EQUIPE
Não prometa horário. Jeito de escrever: ${settings.tone}

<base_de_conhecimento>
${settings.knowledgeBase || '(vazia)'}
</base_de_conhecimento>

Serviços e valores:
${prices || '(nenhum)'}`,
      prompt: `Pergunta da cliente: """${maskForAi(text)}"""`,
      maxTokens: 2000,
    });
    const answer = out.trim();
    return !answer || answer.includes('EQUIPE') ? null : answer;
  } catch {
    return null;
  }
}
