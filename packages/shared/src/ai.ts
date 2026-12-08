import { z } from 'zod';

/**
 * IA no atendimento (Claude): sugerir a próxima resposta e resumir a conversa,
 * usando a base de conhecimento do studio. A equipe sempre revisa antes de enviar.
 */
export const aiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  /** Tudo o que a IA pode usar para responder: serviços, cuidados, políticas, endereço, formas de pagamento… */
  knowledgeBase: z
    .string()
    .trim()
    .max(30000, 'A base de conhecimento passou de 30 mil caracteres.')
    .default(
      `Browtique | Sobrancelhas & Estética — studio da Loren Freitas.
Endereço: Rua Halfeld 525 loja 116 - Galeria Comercial Solar (próximo a Mega Vale do calçadão).

Políticas de atendimento:
- Tolerância de atraso: 10 minutos.
- Reagendamento ou cancelamento pedido depois do lembrete: é cobrado 100% do valor do serviço para garantir o novo horário.
- Não comparecimento sem aviso: é cobrado o valor integral do procedimento.
- Pedimos que a cliente venha sem acompanhantes (espaço limitado).
- Para reagendar, avisar com 48 h de antecedência.`,
    ),
  /** Quando o robô não entende, a IA tenta responder com a base de conhecimento (se não souber, chama a equipe). */
  autoReply: z.boolean().default(false),
  /** Como a equipe escreve (a IA imita). */
  tone: z
    .string()
    .trim()
    .max(1000)
    .default('Simpática, acolhedora e objetiva. Mensagens curtas, como no WhatsApp. Usa emojis com moderação (💖 ✨). Trata a cliente pelo primeiro nome.'),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;
export const DEFAULT_AI_SETTINGS: AiSettings = aiSettingsSchema.parse({});

export interface AiStatus {
  /** Há chave da API configurada no servidor. */
  configured: boolean;
  /** Ligada pela admin. */
  enabled: boolean;
}

/** Ajustes de texto que a atendente pede antes de enviar. */
export const REWRITE_MODES = ['corrigir', 'simpatica', 'curta', 'variar', 'ingles', 'espanhol'] as const;
export type RewriteMode = (typeof REWRITE_MODES)[number];
export const REWRITE_LABELS: Record<RewriteMode, string> = {
  corrigir: 'Corrigir português',
  simpatica: 'Deixar mais simpática',
  curta: 'Deixar mais curta',
  variar: 'Escrever de outro jeito',
  ingles: 'Traduzir para inglês',
  espanhol: 'Traduzir para espanhol',
};
export const rewriteSchema = z.object({
  text: z.string().trim().min(1, 'Escreva o texto primeiro.').max(4000),
  mode: z.enum(REWRITE_MODES),
});
