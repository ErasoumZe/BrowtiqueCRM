import { AppError } from '../../http/errors';
import type { AiClient } from './ai.client';

/**
 * Cliente do Gemini (Google), pela API REST (sem biblioteca extra).
 * GEMINI_API_KEY liga; GEMINI_MODEL troca o modelo (padrão: o "flash" mais recente, que o Google mantém atualizado).
 * Plano gratuito: o Google pode usar o que é enviado, por isso o robô só manda a última mensagem mascarada
 * e nunca assunto de saúde (ver chatbot-guided).
 */
export const GEMINI_DEFAULT_MODEL = 'gemini-flash-latest';

export function createGeminiAi(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): AiClient | null {
  const key = env.GEMINI_API_KEY;
  if (!key) return null;
  const model = env.GEMINI_MODEL || GEMINI_DEFAULT_MODEL;
  const client: AiClient = {
    async transcribe(audio, mime) {
      return client.complete({
        system: 'Você transcreve áudios de WhatsApp em português do Brasil. Escreva só o que foi falado, sem comentários. Se não houver fala, responda: (sem fala)',
        prompt: 'Transcreva este áudio.',
        maxTokens: 4000,
        audio: { data: audio, mime: mime.split(';')[0]!.trim() || 'audio/ogg' },
      });
    },
    async complete({ system, prompt, maxTokens = 2000, json = false, audio }) {
      let res: Response;
      try {
        res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [
              {
                role: 'user',
                parts: [{ text: prompt }, ...(audio ? [{ inlineData: { mimeType: audio.mime, data: audio.data.toString('base64') } }] : [])],
              },
            ],
            generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
          }),
          signal: AbortSignal.timeout(audio ? 90_000 : 25_000),
        });
      } catch {
        throw new AppError(502, 'ai_offline', 'Não consegui falar com a IA. Confira a internet do servidor.');
      }
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        const body = await res.text().catch(() => '');
        if (/API_KEY|PERMISSION|key/i.test(body) || res.status !== 400)
          throw new AppError(503, 'ai_key', 'A chave da IA não foi aceita. Confira a configuração do servidor.');
        throw new AppError(502, 'ai_error', 'A IA não respondeu. Tente de novo.');
      }
      if (res.status === 429) throw new AppError(429, 'ai_busy', 'A IA está ocupada agora (ou o limite grátis do dia acabou). Tente de novo mais tarde.');
      if (!res.ok) throw new AppError(502, 'ai_error', 'A IA não respondeu. Tente de novo.');
      const data = (await res.json().catch(() => null)) as {
        promptFeedback?: { blockReason?: string };
        candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
      } | null;
      if (data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason === 'SAFETY')
        throw new AppError(422, 'ai_refused', 'A IA não quis responder esta conversa. Responda por conta própria.');
      const text = (data?.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => !p.thought)
        .map((p) => p.text ?? '')
        .join('')
        .trim();
      if (!text) throw new AppError(502, 'ai_empty', 'A IA não devolveu nada. Tente de novo.');
      return text;
    },
  };
  return client;
}
