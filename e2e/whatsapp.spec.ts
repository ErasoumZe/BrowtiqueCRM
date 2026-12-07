import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha').fill('senha-e2e-123');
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

  await page.getByLabel('Mensagem').fill('Tenho às 15h, pode ser?');
  await page.getByLabel('Mensagem').press('Enter');
  await expect(page.getByLabel('Enviada').last()).toBeVisible();
  await expect(page.getByText(/com Loren/)).toBeVisible();

  await page.getByRole('button', { name: 'Encerrar' }).click();
  await expect(page.getByRole('button', { name: 'Reabrir' })).toBeVisible();
});
