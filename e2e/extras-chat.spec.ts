import { expect, test, type Page } from '@playwright/test';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('envia cartão de contato e figurinha; emojis com busca em português', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-4);

  await page.goto('/whatsapp');
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3299444${suffix}`);
  await sim.getByLabel('Nome no WhatsApp (opcional)').fill(`Lia ${suffix}`);
  await sim.getByLabel('Mensagem').fill('Me passa o contato da Yara?');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();
  await page.getByRole('link', { name: new RegExp(`Lia ${suffix}`) }).click();

  // Cartão de contato.
  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Contato' }).click();
  const contact = page.getByRole('dialog');
  await contact.getByLabel('Nome', { exact: true }).fill('Yara Design');
  await contact.getByLabel('Telefone').pressSequentially('32988881111');
  await contact.getByRole('button', { name: 'Enviar contato' }).click();
  const card = page.locator('[id^="msg-"]').filter({ hasText: 'Yara Design' });
  await expect(card.getByText('(32) 98888-1111')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Conversar' })).toBeVisible();

  // Figurinha feita a partir de uma foto (vira WebP no navegador).
  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Figurinha' }).click();
  await page.getByLabel('Escolher foto da figurinha').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('[id^="msg-"] img[src*="/media"]').last()).toBeVisible();

  // Emojis: busca em português insere no campo.
  await page.getByRole('button', { name: 'Emojis' }).click();
  await page.getByLabel('Pesquisar emoji').fill('coração vermelho');
  await page.getByRole('button', { name: 'coração vermelho' }).click();
  await expect(page.getByLabel('Mensagem', { exact: true })).toHaveValue('❤️');
});
