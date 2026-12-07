import type { Ctx } from '../../context';

/** Mensagem nova da cliente (texto), avisada para quem precisar reagir (ex.: resposta "1"/"2" da confirmação). */
export interface InboundText {
  conversationId: string;
  phone: string;
  text: string;
}

type Hook = (ctx: Ctx, message: InboundText) => Promise<void>;

/** Ganchos por app (cada servidor/teste tem os seus), para não vazar entre instâncias. */
const hooks = new WeakMap<object, Hook[]>();

export function onInboundText(ctx: Ctx, hook: Hook) {
  const list = hooks.get(ctx.db) ?? [];
  list.push(hook);
  hooks.set(ctx.db, list);
}

export async function runInboundHooks(ctx: Ctx, message: InboundText) {
  for (const hook of hooks.get(ctx.db) ?? []) {
    try {
      await hook(ctx, message);
    } catch (err) {
      console.warn(`[whatsapp] gancho falhou: ${(err as Error).message}`);
    }
  }
}
