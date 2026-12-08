import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('configura automações, cria follow-up e agenda mensagem na conversa', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-4);

  // 1) Liga a confirmação de horário e confere que ficou salvo.
  await page.getByRole('navigation').getByRole('link', { name: 'Automações' }).click();
  await page.getByRole('switch', { name: 'Confirmação ligada' }).click();
  await expect(page.getByText('Salvo ✓')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Confirmação ligada' })).toHaveAttribute('aria-checked', 'true');

  // 2) Regra de follow-up: 48 h em "Orçamento enviado" → move para "1º follow-up".
  await page.getByRole('button', { name: 'Nova regra' }).nth(1).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Quando o cartão ficar parado em').selectOption({ label: 'Orçamento enviado' });
  await dialog.getByLabel('Texto').fill('Oi #primeiroNome! Conseguiu ver o orçamento? 💕');
  await dialog.getByLabel('Depois de enviar, mover o cartão para').selectOption({ label: '1º follow-up' });
  await dialog.getByRole('button', { name: 'Salvar regra' }).click();
  await expect(page.getByText('Orçamento enviado · 48 h')).toBeVisible();

  // 3) Agenda uma mensagem dentro de uma conversa.
  await page.goto('/whatsapp');
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3299333${suffix}`);
  await sim.getByLabel('Nome no WhatsApp (opcional)').fill(`Rafa ${suffix}`);
  await sim.getByLabel('Mensagem').fill('Me lembra amanhã?');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();
  await page.getByRole('link', { name: new RegExp(`Rafa ${suffix}`) }).click();

  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Agendar mensagem' }).click();
  const schedule = page.getByRole('dialog');
  await schedule.getByLabel('Texto').fill('Bom dia! Lembrete do seu horário de hoje 💕');
  await schedule.getByRole('button', { name: 'Agendar' }).click();
  await expect(page.getByText(/1 mensagem agendada para/)).toBeVisible();

  await page.getByText(/1 mensagem agendada para/).click();
  await page.getByRole('button', { name: 'Cancelar mensagem agendada' }).click();
  await expect(page.getByText(/mensagem agendada para/)).toBeHidden();
});
