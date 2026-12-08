import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('lança recebimento e despesa com máscara de reais e confere o saldo do dia', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Caixa' }).click();
  await expect(page.getByRole('heading', { name: 'Caixa' })).toBeVisible();

  await page.getByRole('button', { name: 'Novo recebimento' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Descrição').fill('Sérum de sobrancelha');
  await dialog.getByLabel('Valor').pressSequentially('9000');
  await expect(dialog.getByLabel('Valor')).toHaveValue('R$ 90,00');
  await dialog.getByRole('tab', { name: 'Dinheiro' }).click();
  await dialog.getByRole('button', { name: 'Registrar recebimento' }).click();
  await expect(page.getByText('Sérum de sobrancelha')).toBeVisible();

  await page.getByRole('button', { name: 'Nova despesa' }).click();
  await dialog.getByLabel('Descrição').fill('Linha e pinças');
  await dialog.getByLabel('Valor').pressSequentially('2500');
  await dialog.getByRole('button', { name: 'Registrar despesa' }).click();
  await expect(page.getByText('Linha e pinças')).toBeVisible();

  await expect(page.getByText('R$ 65,00')).toBeVisible();

  // Recebimento avulso não gera repasse.
  await page.getByRole('tab', { name: 'Repasses' }).click();
  await expect(page.getByText(/Nenhum atendimento pago com repasse/)).toBeVisible();
});
