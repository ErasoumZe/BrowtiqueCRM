import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('chat como no WhatsApp Web: formatação, editar, selecionar várias, arquivar e silenciar', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-4);
  const name = `Cliente Web ${suffix}`;
  // Mensagem da cliente com formatação (pelo simulador).
  const res = await page.request.post('/api/whatsapp/simulator/incoming', {
    data: { phone: `3299777${suffix}`, name, text: 'Quero *henna* e _design_ ~amanhã~ sábado' },
  });
  expect(res.ok()).toBeTruthy();

  await page.goto('/whatsapp');
  const row = page.getByRole('link', { name: new RegExp(name) });
  await row.click();
  // Formatação do WhatsApp aparece formatada (sem os símbolos).
  await expect(page.locator('strong', { hasText: 'henna' })).toBeVisible();
  await expect(page.locator('em', { hasText: 'design' })).toBeVisible();
  await expect(page.locator('s', { hasText: 'amanhã' })).toBeVisible();

  // Enviar e editar (até 15 min).
  const box = page.getByLabel('Mensagem', { exact: true });
  await box.fill('Temos sabado as 10h');
  await box.press('Enter');
  await expect(page.getByLabel('Enviada').last()).toBeVisible();
  const mine = page.locator('[id^="msg-"]', { hasText: 'Temos sabado as 10h' });
  await mine.getByRole('button', { name: 'Opções da mensagem' }).click();
  await page.getByRole('menuitem', { name: 'Editar' }).click();
  await page.getByLabel('Texto da mensagem').fill('Temos sábado às 10h');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Temos sábado às 10h')).toBeVisible();
  await expect(page.getByText('editada ·')).toBeVisible();

  // Selecionar várias e favoritar.
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await page.getByRole('menuitem', { name: 'Selecionar mensagens' }).click();
  await page.locator('[id^="msg-"]').first().click();
  await page.locator('[id^="msg-"]').last().click();
  await expect(page.getByText('2 selecionadas')).toBeVisible();
  await page.getByRole('button', { name: 'Favoritar' }).click();
  await expect(page.getByLabel('Favoritada')).toHaveCount(2);

  // Silenciar e arquivar pelo menu da conversa.
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await page.getByRole('button', { name: '8 horas' }).click();
  await expect(row.getByLabel('Silenciada')).toBeVisible();
  await page.getByRole('button', { name: 'Mais opções' }).click();
  await page.getByRole('menuitem', { name: 'Arquivar' }).click();
  await expect(row).toBeHidden();
  await page.getByRole('tab', { name: 'Arquivadas' }).click();
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();

  // Busca dentro das mensagens (de todas as conversas).
  await page.getByRole('tab', { name: 'Todas' }).click();
  await page.getByLabel('Buscar conversas').fill('sábado às 10h');
  await page.getByRole('tab', { name: 'Arquivadas' }).click();
  await expect(page.getByText('🔎 Temos sábado às 10h')).toBeVisible();
});
