import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('mensagem chega em tempo real, a equipe responde e assume a conversa', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  await page.getByRole('navigation').getByRole('link', { name: 'WhatsApp' }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();

  const suffix = String(Date.now()).slice(-4);
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Telefone').pressSequentially(`3299888${suffix}`);
  await dialog.getByLabel('Nome no WhatsApp (opcional)').fill(`Cliente E2E ${suffix}`);
  await dialog.getByLabel('Mensagem').fill('Oi! Tem horário amanhã?');
  await dialog.getByRole('button', { name: 'Receber mensagem' }).click();

  const row = page.getByRole('link', { name: new RegExp(`Cliente E2E ${suffix}`) });
  await expect(row).toBeVisible();
  await expect(row.getByLabel('1 não lidas')).toBeVisible();

  await row.click();
  await expect(page.getByText('Oi! Tem horário amanhã?').last()).toBeVisible();
  await expect(row.getByLabel('1 não lidas')).toBeHidden();

  await page.getByLabel('Mensagem', { exact: true }).fill('Tenho às 15h, pode ser?');
  await page.getByLabel('Mensagem', { exact: true }).press('Enter');
  await expect(page.getByLabel('Enviada').last()).toBeVisible();
  await expect(page.getByText(/com Loren/)).toBeVisible();

  // Dados do contato: encerrar e reabrir o atendimento.
  await page.getByRole('button', { name: 'Dados do contato' }).click();
  const panel = page.getByRole('complementary', { name: 'Dados do contato' });
  await panel.getByRole('button', { name: 'Encerrar atendimento' }).click();
  await expect(panel.getByRole('button', { name: 'Reabrir atendimento' })).toBeVisible();
  await panel.getByRole('button', { name: 'Fechar dados do contato' }).click();

  // Responder citando, reagir e apagar para todos (simulador).
  await page.getByText('Oi! Tem horário amanhã?').last().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Responder' }).click();
  await expect(page.getByLabel('Respondendo a mensagem')).toContainText('Oi! Tem horário amanhã?');
  await page.getByLabel('Mensagem', { exact: true }).fill('Às 10h também tenho');
  await page.getByLabel('Mensagem', { exact: true }).press('Enter');
  const reply = page.locator('[id^="msg-"]').filter({ hasText: 'Às 10h também tenho' });
  await expect(reply.getByRole('button', { name: /Oi! Tem horário amanhã?/ })).toBeVisible();

  const original = page.locator('[id^="msg-"]').filter({ hasText: 'Oi! Tem horário amanhã?' }).first();
  await original.getByText('Oi! Tem horário amanhã?').click({ button: 'right' });
  await page.getByRole('button', { name: 'Reagir com ❤️' }).click();
  await expect(page.getByLabel('Reações: ❤️')).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await reply.getByText('Às 10h também tenho').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Apagar para todos' }).click();
  await expect(page.getByText('Você apagou esta mensagem')).toBeVisible();
});
