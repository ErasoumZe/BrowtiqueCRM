import { chatbotSettingsSchema } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import type { Ctx } from '../../context';
import { requireAdmin, requireScreen } from '../auth/guards';
import { onInboundText } from '../whatsapp/hooks';
import { activeBotConversations, getBotSettings, handleBotInbound, saveBotSettings } from './chatbot.service';

/** Robô de atendimento: configuração (só admin) e quais conversas ele está atendendo. */
export function registerChatbotRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db } = ctx;
  // Registrado depois das automações: a resposta "1"/"2" da confirmação é tratada antes.
  onInboundText(ctx, (c, message) => handleBotInbound(c, message));

  app.get('/api/chatbot/settings', async (req) => {
    requireAdmin(req);
    return getBotSettings(db);
  });
  app.put('/api/chatbot/settings', async (req) => {
    const me = requireAdmin(req);
    return saveBotSettings(db, me.id, chatbotSettingsSchema.parse(req.body));
  });
  app.get('/api/chatbot/active', async (req) => {
    requireScreen(req, 'whatsapp');
    return activeBotConversations(db);
  });
}
