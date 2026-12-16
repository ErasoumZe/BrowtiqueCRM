import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('cadastra produto, vende pelo carrinho e o estoque baixa', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Produtos' }).click();

  await page.getByRole('button', { name: 'Novo produto' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome do produto').fill('Sérum E2E');
  await dialog.getByLabel('Preço de venda').pressSequentially('8900');
  // Produto novo vem sem controle de estoque: liga para contar.
  await expect(dialog.getByLabel('Quantidade em estoque')).toHaveCount(0);
  await dialog.getByRole('switch', { name: 'Controlar estoque' }).click();
  await dialog.getByLabel('Quantidade em estoque').fill('5');
  await dialog.getByRole('button', { name: 'Salvar produto' }).click();
  await expect(page.getByText('5 un.')).toBeVisible();

  await page.getByRole('button', { name: 'Nova venda' }).click();
  await dialog.getByRole('button', { name: 'Mais Sérum E2E' }).click();
  await dialog.getByRole('button', { name: 'Mais Sérum E2E' }).click();
  await dialog.getByRole('button', { name: 'Registrar venda · R$ 178,00' }).click();
  await expect(page.getByText('3 un.')).toBeVisible();

  await page.getByRole('navigation').getByRole('link', { name: 'Caixa' }).click();
  await expect(page.getByText('Venda: Sérum E2E ×2')).toBeVisible();
});
