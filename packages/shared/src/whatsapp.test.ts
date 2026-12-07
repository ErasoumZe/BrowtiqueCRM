import { describe, expect, it } from 'vitest';
import { SCREEN_LABELS, SCREENS } from './screens';
import { deliverySeconds, sendMessageSchema, simulateIncomingSchema, startConversationSchema, STATUS_RANK } from './whatsapp';

describe('WhatsApp', () => {
  it('tem tela própria de permissão', () => {
    expect(SCREENS).toContain('whatsapp');
    expect(SCREEN_LABELS.whatsapp).toBe('WhatsApp');
  });

  it('normaliza o telefone, inclusive sem o 9 do formato antigo', () => {
    expect(startConversationSchema.parse({ phone: '(32) 99118-1088' }).phone).toBe('+5532991181088');
    expect(simulateIncomingSchema.parse({ phone: '553291181088', text: 'oi' }).phone).toBe('+5532991181088');
  });

  it('não envia mensagem vazia', () => {
    expect(sendMessageSchema.safeParse({ text: '   ' }).error?.issues[0]?.message).toBe('Escreva a mensagem.');
  });

  it('status só avança', () => {
    expect(STATUS_RANK.lida).toBeGreaterThan(STATUS_RANK.entregue);
  });

  it('mostra o tempo até a entrega', () => {
    const createdAt = '2026-12-07T15:00:00.000Z';
    expect(deliverySeconds({ createdAt, deliveredAt: '2026-12-07T15:00:00.840Z' })).toBe('0,8 s');
    expect(deliverySeconds({ createdAt, deliveredAt: '2026-12-07T15:00:12.000Z' })).toBe('12,0 s');
    expect(deliverySeconds({ createdAt, deliveredAt: null })).toBeNull();
  });
});
