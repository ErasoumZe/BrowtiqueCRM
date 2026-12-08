import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('cliente que escreve entra no funil; arrastar muda a etapa; valor aparece no relatório', async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-4);

  // Uma cliente nova escreve (simulador) e entra sozinha em "Novo contato".
  await page.goto('/whatsapp');
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3299666${suffix}`);
  await sim.getByLabel('Nome no WhatsApp (opcional)').fill(`Carla ${suffix}`);
  await sim.getByLabel('Mensagem').fill('Quero saber de micro');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();

  // Dentro da conversa aparece a etapa.
  await page.getByRole('link', { name: new RegExp(`Carla ${suffix}`) }).click();
  await expect(page.getByRole('button', { name: 'Etapa no funil' })).toContainText('Novo contato');

  await page.getByRole('navigation').getByRole('link', { name: 'Funil' }).click();
  const novo = page.getByRole('region', { name: 'Etapa Novo contato' });
  const card = novo.getByRole('button', { name: `Cartão de Carla ${suffix}` });
  await expect(card).toBeVisible();

  // Arrasta para "Orçamento enviado".
  const orcamento = page.getByRole('region', { name: 'Etapa Orçamento enviado' });
  await card.dragTo(orcamento);
  await expect(orcamento.getByRole('button', { name: `Cartão de Carla ${suffix}` })).toBeVisible();

  // Abre o cartão e coloca o valor do negócio.
  await orcamento.getByRole('button', { name: `Cartão de Carla ${suffix}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Valor do negócio').pressSequentially('60000');
  await dialog.getByLabel('Anotações').fill('Quer micro em janeiro');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(orcamento.getByText('R$ 600,00').first()).toBeVisible();

  // Histórico mostra de onde veio.
  await orcamento.getByRole('button', { name: `Cartão de Carla ${suffix}` }).click();
  await expect(dialog.getByText('mensagem no WhatsApp')).toBeVisible();
  await expect(dialog.getByText('Novo contato →')).toBeVisible();
  await dialog.getByRole('button', { name: 'Fechar' }).click();

  // Relatório.
  await page.getByRole('tab', { name: 'Relatório' }).click();
  await expect(page.getByText('Entraram no funil')).toBeVisible();
  await expect(page.getByRole('row', { name: /Orçamento enviado/ })).toContainText('R$');
});
