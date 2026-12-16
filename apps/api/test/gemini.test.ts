import { describe, expect, it } from 'vitest';
import { createGeminiAi } from '../src/modules/ai/gemini.client';

const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('cliente do Gemini', () => {
  it('sem GEMINI_API_KEY fica desligado', () => {
    expect(createGeminiAi({})).toBeNull();
  });

  it('manda instruções, mensagem e chave no cabeçalho; devolve o texto (sem o "pensamento")', async () => {
    let sent: { url: string; init: RequestInit } | null = null;
    const ai = createGeminiAi({ GEMINI_API_KEY: 'k-teste' }, (async (url: string, init: RequestInit) => {
      sent = { url, init };
      return reply(200, { candidates: [{ content: { parts: [{ text: 'pensando…', thought: true }, { text: '{"name":"Ana"}' }] } }] })();
    }) as unknown as typeof fetch)!;
    const text = await ai.complete({ system: 'regras', prompt: 'oi', json: true, maxTokens: 300 });
    expect(text).toBe('{"name":"Ana"}');
    expect(sent!.url).toContain('models/gemini-flash-latest:generateContent');
    expect((sent!.init.headers as Record<string, string>)['x-goog-api-key']).toBe('k-teste');
    const body = JSON.parse(String(sent!.init.body));
    expect(body.systemInstruction.parts[0].text).toBe('regras');
    expect(body.generationConfig).toEqual({ maxOutputTokens: 300, responseMimeType: 'application/json' });
  });

  it('erros viram mensagens em português', async () => {
    const busy = createGeminiAi({ GEMINI_API_KEY: 'k' }, reply(429, {}) as unknown as typeof fetch)!;
    await expect(busy.complete({ system: 's', prompt: 'p' })).rejects.toMatchObject({ code: 'ai_busy' });
    const key = createGeminiAi({ GEMINI_API_KEY: 'k' }, reply(403, { error: { status: 'PERMISSION_DENIED' } }) as unknown as typeof fetch)!;
    await expect(key.complete({ system: 's', prompt: 'p' })).rejects.toMatchObject({ code: 'ai_key' });
    const blocked = createGeminiAi({ GEMINI_API_KEY: 'k' }, reply(200, { promptFeedback: { blockReason: 'SAFETY' } }) as unknown as typeof fetch)!;
    await expect(blocked.complete({ system: 's', prompt: 'p' })).rejects.toMatchObject({ code: 'ai_refused' });
  });
});
