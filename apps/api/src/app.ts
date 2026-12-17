import cookie from '@fastify/cookie';
import { createResendMailer, type Mailer } from './modules/email/mailer';
import { createGmailMailer } from './modules/email/gmail.provisorio';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { PHOTO_MAX_BYTES } from '@browtique/shared';
import Fastify from 'fastify';
import type { Config } from './config';
import type { Ctx } from './context';
import type { Db } from './db/db';
import { installErrorHandler } from './http/errors';
import { registerAuthRoutes } from './modules/auth/auth.routes';
import { installAuth } from './modules/auth/guards';
import { registerCatalogRoutes } from './modules/catalog/catalog.routes';
import { registerClinicalRoutes } from './modules/clinical/clinical.routes';
import { registerClientRoutes } from './modules/clients/clients.routes';
import { registerClientOptionRoutes } from './modules/clients/options.routes';
import { registerReferralRoutes } from './modules/clients/referrals';
import { registerNotificationRoutes } from './modules/notifications/notifications.routes';
import { registerFinanceRoutes } from './modules/finance/finance.routes';
import { registerInventoryRoutes } from './modules/inventory/inventory.routes';
import { registerPermissionRoutes } from './modules/permissions/permissions.routes';
import { registerScheduleRoutes } from './modules/schedule/schedule.routes';
import { registerUserRoutes } from './modules/users/users.routes';
import { EventHub } from './modules/whatsapp/events';
import { createProviderFromConfig } from './modules/whatsapp/factory';
import type { WhatsAppProvider } from './modules/whatsapp/provider';
import { registerFunnelRoutes } from './modules/funnel/funnel.routes';
import { registerPixRoutes } from './modules/payments/pix.routes';
import { registerCardMachineRoutes } from './modules/payments/card-machines';
import { registerAutomationRoutes } from './modules/automations/automations.routes';
import { registerDashboardRoutes } from './modules/dashboard/dashboard.routes';
import { registerCampaignRoutes } from './modules/campaigns/campaigns.routes';
import { registerDeskRoutes } from './modules/desk/desk.routes';
import { registerExportRoutes } from './modules/exports/exports.routes';
import { registerIntegrationRoutes } from './modules/integrations/integrations.routes';
import { registerChatbotRoutes } from './modules/chatbot/chatbot.routes';
import { registerTagRoutes } from './modules/whatsapp/tags.routes';
import { registerNoteRoutes } from './modules/whatsapp/notes.routes';
import { registerGalleryRoutes } from './modules/gallery/gallery.routes';
import { createAnthropicAi, type AiClient } from './modules/ai/ai.client';
import { createGeminiAi } from './modules/ai/gemini.client';
import { registerAiRoutes } from './modules/ai/ai.routes';
import { registerQuickReplyRoutes } from './modules/whatsapp/quick-replies.routes';
import { registerWhatsAppRoutes } from './modules/whatsapp/whatsapp.routes';
import { registerWhatsAppManageRoutes } from './modules/whatsapp/whatsapp.manage';
import type { Storage } from './storage/storage';

/** A Resend (domínio próprio) vem primeiro; o Gmail é provisório. */
function defaultMailer(config: Config): Mailer | null {
  if (config.email) return createResendMailer(config.email);
  if (config.gmail) return createGmailMailer(config.gmail);
  return null;
}

export async function buildApp({
  db,
  config,
  storage,
  whatsapp = createProviderFromConfig(config),
  events = new EventHub(),
  // IA do sistema: Gemini se houver GEMINI_API_KEY; senão Claude (ANTHROPIC_API_KEY). Trocar é só mudar a chave.
  ai = createGeminiAi() ?? createAnthropicAi(),
  mailer,
  logger = false,
}: {
  db: Db;
  config: Config;
  storage: Storage;
  whatsapp?: WhatsAppProvider;
  events?: EventHub;
  ai?: AiClient | null;
  mailer?: Mailer | null;
  logger?: boolean;
}) {
  const app = Fastify({ logger, trustProxy: true });
  // A API aceita JSON e, só no envio de fotos, multipart. Texto puro de formulário é recusado.
  app.removeContentTypeParser('text/plain');
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(multipart, { limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 5 } });
  if (config.webDistDir) {
    await app.register(fastifyStatic, { root: config.webDistDir });
  }
  installErrorHandler(app, Boolean(config.webDistDir));

  installAuth(app, db);
  const ctx: Ctx = {
    db, config, storage, whatsapp, events, ai,
    mailer: mailer === undefined ? defaultMailer(config) : mailer,
  };
  registerAuthRoutes(app, ctx);
  registerUserRoutes(app, ctx);
  registerPermissionRoutes(app, ctx);
  registerClientRoutes(app, ctx);
  registerClientOptionRoutes(app, ctx);
  registerReferralRoutes(app, ctx);
  registerNotificationRoutes(app, ctx);
  registerCatalogRoutes(app, ctx);
  registerScheduleRoutes(app, ctx);
  registerClinicalRoutes(app, ctx);
  registerFinanceRoutes(app, ctx);
  registerInventoryRoutes(app, ctx);
  registerWhatsAppRoutes(app, ctx);
  registerWhatsAppManageRoutes(app, ctx);
  registerQuickReplyRoutes(app, ctx);
  registerFunnelRoutes(app, ctx);
  registerPixRoutes(app, ctx);
  registerCardMachineRoutes(app, ctx);
  registerAutomationRoutes(app, ctx);
  registerDashboardRoutes(app, ctx);
  // Antes do robô: o "SAIR" da cliente é tratado primeiro.
  registerCampaignRoutes(app, ctx);
  registerChatbotRoutes(app, ctx);
  registerTagRoutes(app, ctx);
  registerNoteRoutes(app, ctx);
  registerGalleryRoutes(app, ctx);
  registerAiRoutes(app, ctx);
  registerDeskRoutes(app, ctx);
  registerExportRoutes(app, ctx);
  registerIntegrationRoutes(app, ctx);

  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
