import type { Config } from './config';
import type { Db } from './db/db';
import type { EventHub } from './modules/whatsapp/events';
import type { WhatsAppProvider } from './modules/whatsapp/provider';
import type { Storage } from './storage/storage';

export interface Ctx {
  db: Db;
  config: Config;
  storage: Storage;
  whatsapp: WhatsAppProvider;
  events: EventHub;
}
