import Anthropic from '@anthropic-ai/sdk';
import { AppError } from '../../http/errors';

/** Pedido para a IA: instruções fixas (vão para o cache) + o conteúdo da vez. */
export interface AiRequest {
  /** Instruções e base de conhecimento: iguais entre chamadas, por isso ficam no cache. */
  system: string;
  prompt: string;
  maxTokens?: number;
  /** Pede a resposta em JSON (usado pelo robô para entender frases livres). */
  json?: boolean;
  /** Áudio junto (transcrição; só o Gemini aceita). */
  audio?: { data: Buffer; mime: string };
}

export interface AiClient {
  complete(req: AiRequest): Promise<string>;
  /** Transcreve um áudio (só quem aceita áudio, como o Gemini). */
  transcribe?(audio: Buffer, mime: string): Promise<string>;
}

export const AI_MODEL = 'claude-opus-5-5';

/**
 * Cliente do Claude. Sem ANTHROPIC_API_KEY (ou login do `ant`) no servidor, a IA fica indisponível.
 * Esforço baixo: são mensagens curtas de chat, não precisa pensar muito (mais rápido e mais barato).
 */
export function createAnthropicAi(env: NodeJS.ProcessEnv = process.env): AiClient | null {
  if (!env.ANTHROPIC_API_KEY && !env.ANTHROPIC_AUTH_TOKEN) return null;
  const client = new Anthropic();
  return {
    async complete({ system, prompt, maxTokens = 2000, json = false }) {
      try {
        const res = await client.beta.messages.create({
          model: AI_MODEL,
          max_tokens: maxTokens,
          // Se o modelo recusar por segurança, a própria API tenta outro modelo na mesma chamada.
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'low' },
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content: json ? `${prompt}\n\nResponda só com o JSON, sem texto em volta.` : prompt }],
        });
        if (res.stop_reason === 'refusal') throw new AppError(422, 'ai_refused', 'A IA não quis responder esta conversa. Responda por conta própria.');
        const text = res.content
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join('')
          .trim();
        if (!text) throw new AppError(502, 'ai_empty', 'A IA não devolveu nada. Tente de novo.');
        return text;
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError)
          throw new AppError(503, 'ai_key', 'A chave da IA não foi aceita. Confira a configuração do servidor.');
        if (err instanceof Anthropic.RateLimitError) throw new AppError(429, 'ai_busy', 'A IA está ocupada agora. Tente de novo em alguns segundos.');
        if (err instanceof Anthropic.APIError) throw new AppError(502, 'ai_error', 'A IA não respondeu. Tente de novo.');
        throw new AppError(502, 'ai_offline', 'Não consegui falar com a IA. Confira a internet do servidor.');
      }
    },
  };
}
