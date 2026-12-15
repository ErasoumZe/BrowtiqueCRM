import type { Config } from './config';
import type { Db } from './db/db';
import type { EventHub } from './modules/whatsapp/events';
import type { WhatsAppProvider } from './modules/whatsapp/provider';
import type { AiClient } from './modules/ai/ai.client';
import type { Storage } from './storage/storage';
import type { Mailer } from './modules/email/mailer';

export interface Ctx {
  db: Db;
  config: Config;
  storage: Storage;
  whatsapp: WhatsAppProvider;
  events: EventHub;
  /** Claude (null quando não há chave configurada). */
  ai: AiClient | null;
  /** Envio de e-mail (null quando a Resend não está configurada). */
  mailer: Mailer | null;
}
