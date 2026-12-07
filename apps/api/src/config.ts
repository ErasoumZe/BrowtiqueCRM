import path from 'node:path';
import { WA_PROVIDERS, type WaProvider } from '@browtique/shared';

export interface Config {
  appUrl: string;
  cookieSecure: boolean;
  sessionDays: number;
  inviteHours: number;
  webDistDir: string | null;
  whatsapp: {
    provider: WaProvider;
    /** Segredo na URL do webhook; sem ele, o webhook fica desligado. */
    webhookSecret: string | null;
    evolution: { url: string; apiKey: string; instance: string } | null;
  };
}

function whatsappConfig(env: NodeJS.ProcessEnv): Config['whatsapp'] {
  const provider = (env.WHATSAPP_PROVIDER ?? 'simulador') as WaProvider;
  if (!WA_PROVIDERS.includes(provider)) throw new Error(`WHATSAPP_PROVIDER inválido: ${provider}`);
  const evolution =
    env.EVOLUTION_URL && env.EVOLUTION_API_KEY && env.EVOLUTION_INSTANCE
      ? { url: env.EVOLUTION_URL, apiKey: env.EVOLUTION_API_KEY, instance: env.EVOLUTION_INSTANCE }
      : null;
  if (provider === 'evolution' && !evolution) {
    throw new Error('Para usar a Evolution API, defina EVOLUTION_URL, EVOLUTION_API_KEY e EVOLUTION_INSTANCE.');
  }
  if (provider === 'meta') throw new Error('O conector da API oficial da Meta ainda não foi construído.');
  return { provider, webhookSecret: env.WHATSAPP_WEBHOOK_SECRET || null, evolution };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    cookieSecure: env.NODE_ENV === 'production',
    sessionDays: 30,
    inviteHours: 72,
    webDistDir: env.WEB_DIST_DIR ? path.resolve(env.WEB_DIST_DIR) : null,
    whatsapp: whatsappConfig(env),
  };
}
