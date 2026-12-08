import { describe, expect, it } from 'vitest';
import { aftercareRuleSchema, appointmentVars, automationSettingsSchema, confirmationAnswer, DEFAULT_AUTOMATION_SETTINGS, fillTemplate } from './automations';

describe('automações', () => {
  it('preenche as variáveis e some com as que faltam', () => {
    const vars = { primeiroNome: 'Ana', servico: 'Design', data: '12/12', hora: '15:00', profissional: 'Yara', diaSemana: 'quinta' };
    expect(fillTemplate('Oi #primeiroNome! #servico #diaSemana (#data) às #hora com a #profissional.', vars)).toBe(
      'Oi Ana! Design quinta (12/12) às 15:00 com a Yara.',
    );
    expect(fillTemplate('Oi #primeiroNome, tudo bem?', { primeiroNome: null })).toBe('Oi, tudo bem?');
    // Hashtag que não é variável fica como está.
    expect(fillTemplate('Siga #browtique', vars)).toBe('Siga #browtique');
  });

  it('entende a resposta da confirmação', () => {
    for (const t of ['1', ' 1 ', 'Sim', 'sim!', 'Confirmo', 'ok 👍', 'Pode ser']) expect(confirmationAnswer(t)).toBe('confirmar');
    for (const t of ['2', 'Não posso', 'nao', 'Preciso remarcar', 'remarcar por favor']) expect(confirmationAnswer(t)).toBe('remarcar');
    for (const t of ['Que horas mesmo?', '', '12', 'Simone vai junto']) expect(confirmationAnswer(t)).toBeNull();
  });

  it('configuração padrão é segura (desligada) e valida a janela', () => {
    expect(DEFAULT_AUTOMATION_SETTINGS).toMatchObject({ paused: false, windowStart: '08:00', windowEnd: '20:00', dailyLimit: 150 });
    expect(DEFAULT_AUTOMATION_SETTINGS.confirmation.enabled).toBe(false);
    expect(DEFAULT_AUTOMATION_SETTINGS.birthday.enabled).toBe(false);
    expect(automationSettingsSchema.safeParse({ windowStart: '20:00', windowEnd: '08:00' }).success).toBe(false);
  });

  it('regra precisa de texto ou resposta rápida', () => {
    expect(aftercareRuleSchema.safeParse({ name: 'Cuidados', daysAfter: 1 }).success).toBe(false);
    expect(aftercareRuleSchema.safeParse({ name: 'Cuidados', daysAfter: 1, text: 'Lembre de não molhar 😉' }).success).toBe(true);
  });
});

describe('valor do serviço nas mensagens', () => {
  it('sem valor cadastrado diz "sob consulta" (nunca R$ 0,00)', () => {
    const base = { name: 'Ana Souza', service: 'Brow Lamination', professional: 'Yara', date: '2026-12-09', time: '10:00', weekday: 3, today: '2026-12-08' };
    expect(appointmentVars({ ...base, priceCents: 0 }).valor).toBe('sob consulta');
    expect(appointmentVars({ ...base, priceCents: 5000 }).valor).toBe('R$ 50,00');
  });
});
