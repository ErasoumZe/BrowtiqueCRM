import path from 'node:path';
import { WA_PROVIDERS, type WaProvider } from '@browtique/shared';
import type { EmailConfig } from './modules/email/mailer';
import type { GmailConfig } from './modules/email/gmail.provisorio';

export interface Config {
  appUrl: string;
  cookieSecure: boolean;
  sessionDays: number;
  inviteHours: number;
  webDistDir: string | null;
  /** Tentativas de login por minuto e por IP (proteção contra adivinhar senha). */
  loginMaxPerMinute: number;
  /** Liga o relógio das automações junto com o servidor (os testes chamam o motor à mão). */
  automationsAutoStart: boolean;
  /** Envio de e-mails (convite, nova senha) pela Resend; null = desligado. */
  email: EmailConfig | null;
  /** PROVISÓRIO: envio pelo Gmail até haver domínio próprio (usado só sem a Resend). */
  gmail: GmailConfig | null;
  whatsapp: {
    provider: WaProvider;
    /** Segredo na URL do webhook; sem ele, o webhook fica desligado. */
    webhookSecret: string | null;
    evolution: { url: string; apiKey: string; instance: string } | null;
    /** Pasta da sessão do celular na conexão direta (Baileys). */
    baileysAuthDir: string;
    meta: MetaConfig | null;
    /** Pausa com "digitando…" entre as partes de uma resposta rápida. */
    stepDelayMs: number;
  };
}

export interface MetaConfig {
  /** Token de acesso do usuário do sistema (Meta Business). */
  accessToken: string;
  phoneNumberId: string;
  /** Token que a Meta envia ao verificar a URL do webhook. */
  verifyToken: string;
  /** Segredo do app: confere a assinatura X-Hub-Signature-256 de cada webhook. */
  appSecret: string;
  graphVersion: string;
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
  const meta =
    env.META_ACCESS_TOKEN && env.META_PHONE_NUMBER_ID && env.META_VERIFY_TOKEN && env.META_APP_SECRET
      ? {
          accessToken: env.META_ACCESS_TOKEN,
          phoneNumberId: env.META_PHONE_NUMBER_ID,
          verifyToken: env.META_VERIFY_TOKEN,
          appSecret: env.META_APP_SECRET,
          graphVersion: env.META_GRAPH_VERSION || 'v23.0',
        }
      : null;
  if (provider === 'meta' && !meta) {
    throw new Error(
      'Para usar a API oficial da Meta, defina META_ACCESS_TOKEN, META_PHONE_NUMBER_ID, META_VERIFY_TOKEN e META_APP_SECRET.',
    );
  }
  const webhookSecret = env.WHATSAPP_WEBHOOK_SECRET || null;
  if (provider === 'meta' && !webhookSecret) {
    throw new Error('Para usar a API oficial da Meta, defina também WHATSAPP_WEBHOOK_SECRET (vai na URL do webhook).');
  }
  return {
    provider,
    webhookSecret,
    evolution,
    baileysAuthDir: path.resolve(env.WHATSAPP_AUTH_DIR ?? './.data/whatsapp-auth'),
    meta,
    stepDelayMs: 1500,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    appUrl: (env.APP_URL ?? 'http://localhost:5173').replace(/\/$/, ''),
    cookieSecure: env.NODE_ENV === 'production',
    sessionDays: 30,
    inviteHours: 72,
    webDistDir: env.WEB_DIST_DIR ? path.resolve(env.WEB_DIST_DIR) : null,
    loginMaxPerMinute: 10,
    automationsAutoStart: true,
    email: env.RESEND_API_KEY
      ? { resendApiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM || 'Browtique <onboarding@resend.dev>' }
      : null,
    gmail:
      env.GMAIL_USER && env.GMAIL_APP_PASSWORD
        ? { user: env.GMAIL_USER, appPassword: env.GMAIL_APP_PASSWORD.replace(/\s+/g, ''), fromName: 'Browtique' }
        : null,
    whatsapp: whatsappConfig(env),
  };
}
