import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('fluxo do robô: cria um submenu no quadro, testa a conversa e salva', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 950 });
  await loginAdmin(page);
  await page.goto('/robo');
  const board = page.getByLabel('Quadro do fluxo do robô');
  await expect(board.getByRole('button', { name: /Endereço/ })).toBeVisible();

  // Transforma "Endereço" num submenu com uma opção nova.
  await board.getByRole('button', { name: /Endereço/ }).click();
  await page.getByLabel('O que acontece').selectOption('submenu');
  await page.getByLabel('Frase antes das opções (opcional)').fill('Qual unidade?');
  await board.getByRole('button', { name: /^1\s*Opção/ }).click();
  await page.getByLabel('Nome da opção (o que a cliente lê no menu)').fill('Centro');
  await page.getByLabel('Resposta', { exact: true }).fill('Rua Halfeld 525, loja 116.');
  await expect(board.getByRole('button', { name: /Centro/ })).toBeVisible();

  // Simulador: segue o caminho como a cliente.
  await page.getByRole('tab', { name: 'Testar conversa' }).click();
  const input = page.getByLabel('Mensagem da cliente (teste)');
  const chat = page.getByLabel('Conversa de teste');
  for (const msg of ['oi', '3', '1']) {
    await input.fill(msg);
    await input.press('Enter');
  }
  await expect(chat).toContainText('Qual unidade?');
  await expect(chat).toContainText('Rua Halfeld 525, loja 116.');

  // Salva e confere que ficou gravado.
  await page.getByRole('button', { name: 'Salvar fluxo' }).click();
  await expect(page.getByRole('button', { name: 'Salvo', exact: true })).toBeVisible();
  const saved = await (await page.request.get('/api/chatbot/settings')).json();
  const endereco = saved.options.find((o: { label: string }) => o.label === 'Endereço');
  expect(endereco.action).toBe('submenu');
  expect(endereco.options[0].label).toBe('Centro');
});
