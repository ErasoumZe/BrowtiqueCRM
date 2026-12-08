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

test('cria resposta rápida com texto e foto, usa com / e a foto aparece na conversa', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-5);

  // 1) Cria a resposta: texto com variável + foto da tabela.
  await page.goto('/whatsapp/respostas');
  await page.getByRole('button', { name: 'Nova resposta' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Título').fill(`Preços ${suffix}`);
  await dialog.getByLabel('Atalho').fill(`precos${suffix}`);
  await dialog.getByLabel('Texto da mensagem 1').fill('Oi #primeiroNome! Segue a tabela:');
  await dialog.getByLabel('Escolher arquivo').setInputFiles({ name: 'tabela.png', mimeType: 'image/png', buffer: PNG });
  await expect(dialog.getByText('tabela.png')).toBeVisible();
  await dialog.getByLabel('Legenda da mensagem 2').fill('Valores de dezembro');
  await dialog.getByRole('button', { name: 'Salvar resposta' }).click();
  await expect(page.getByText(`/precos${suffix}`)).toBeVisible();

  // 2) Uma cliente escreve (simulador).
  await page.goto('/whatsapp');
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3299777${suffix.slice(-4)}`);
  await sim.getByLabel('Nome no WhatsApp (opcional)').fill(`Bia ${suffix}`);
  await sim.getByLabel('Mensagem').fill('Quanto custa o design?');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();
  await page.getByRole('link', { name: new RegExp(`Bia ${suffix}`) }).click();

  // 3) Usa a resposta com "/": prévia e envio das duas partes.
  const composer = page.getByLabel('Mensagem', { exact: true });
  await composer.fill(`/precos${suffix}`);
  await page.getByRole('option', { name: new RegExp(`Preços ${suffix}`) }).click();
  const preview = page.getByLabel('Prévia da resposta rápida');
  await expect(preview.getByText(`Oi Bia! Segue a tabela:`)).toBeVisible();
  await preview.getByRole('button', { name: 'Enviar as 2 mensagens' }).click();

  await expect(page.getByText('Oi Bia! Segue a tabela:').last()).toBeVisible();
  await expect(page.getByRole('img', { name: 'Valores de dezembro' })).toBeVisible();
});
