import { audienceSchema, campaignSchema, isOptIn, isOptOut, RECIPIENT_STATUSES } from '@browtique/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Ctx } from '../../context';
import { AppError } from '../../http/errors';
import { requireAdmin } from '../auth/guards';
import { onInboundText } from '../whatsapp/hooks';
import { sendMessage } from '../whatsapp/whatsapp.service';
import {
  deleteCampaign,
  getCampaign,
  isOptedOut,
  listCampaigns,
  listRecipients,
  previewAudience,
  saveCampaign,
  sendCampaignNext,
  sendTest,
  setCampaignStatus,
  setOptOut,
  startCampaign,
} from './campaigns.service';

const idParams = z.object({ id: z.uuid('Campanha inválida.') });

/** Campanhas: só a admin cria e dispara. O "SAIR" da cliente vale para todas as campanhas. */
export function registerCampaignRoutes(app: FastifyInstance, ctx: Ctx): void {
  const { db, config } = ctx;

  // SAIR / VOLTAR A RECEBER chegam pelo WhatsApp.
  onInboundText(ctx, async (c, message) => {
    if (isOptOut(message.text)) {
      if (!(await isOptedOut(db, message.phone))) {
        await setOptOut(db, message.phone, true);
        await sendMessage(
          c,
          null,
          message.conversationId,
          'Pronto! Você não vai mais receber nossas novidades por aqui. Os lembretes dos seus horários continuam. Para voltar a receber, responda VOLTAR A RECEBER 💖',
        );
      }
    } else if (isOptIn(message.text) && (await isOptedOut(db, message.phone))) {
      await setOptOut(db, message.phone, false);
      await sendMessage(c, null, message.conversationId, 'Que bom! Você volta a receber nossas novidades 💖');
    }
  });

  if (config.automationsAutoStart) {
    let timer: NodeJS.Timeout | undefined;
    app.addHook('onReady', async () => {
      timer = setInterval(() => void sendCampaignNext(ctx).catch((err) => app.log.error({ err }, 'campanhas')), 5_000);
    });
    app.addHook('onClose', async () => clearInterval(timer));
  }

  app.get('/api/campaigns', async (req) => {
    requireAdmin(req);
    return listCampaigns(db);
  });
  app.post('/api/campaigns/preview', async (req) => {
    requireAdmin(req);
    return previewAudience(db, audienceSchema.parse(req.body));
  });
  app.post('/api/campaigns', async (req) => {
    const me = requireAdmin(req);
    return saveCampaign(db, me.id, null, campaignSchema.parse(req.body));
  });
  app.get('/api/campaigns/:id', async (req) => {
    requireAdmin(req);
    return getCampaign(db, idParams.parse(req.params).id);
  });
  app.put('/api/campaigns/:id', async (req) => {
    const me = requireAdmin(req);
    return saveCampaign(db, me.id, idParams.parse(req.params).id, campaignSchema.parse(req.body));
  });
  app.delete('/api/campaigns/:id', async (req) => {
    requireAdmin(req);
    await deleteCampaign(db, idParams.parse(req.params).id);
    return { ok: true };
  });
  app.get('/api/campaigns/:id/recipients', async (req) => {
    requireAdmin(req);
    const { status } = z.object({ status: z.enum(RECIPIENT_STATUSES).optional() }).parse(req.query);
    return listRecipients(db, idParams.parse(req.params).id, status);
  });
  app.post('/api/campaigns/:id/test', async (req) => {
    requireAdmin(req);
    const { phone } = z.object({ phone: z.string().min(8, 'Informe o telefone.') }).parse(req.body);
    await sendTest(ctx, idParams.parse(req.params).id, phone);
    return { ok: true };
  });
  app.post('/api/campaigns/:id/start', async (req) => {
    const me = requireAdmin(req);
    const { consent } = z.object({ consent: z.boolean() }).parse(req.body);
    if (!consent) throw new AppError(400, 'validation', 'Confirme que as clientes aceitaram receber mensagens do studio.');
    return startCampaign(db, me.id, idParams.parse(req.params).id);
  });
  app.post('/api/campaigns/:id/:action', async (req) => {
    const me = requireAdmin(req);
    const { id, action } = z.object({ id: z.uuid(), action: z.enum(['pausar', 'retomar', 'cancelar']) }).parse(req.params);
    return setCampaignStatus(db, me.id, id, action);
  });
}
