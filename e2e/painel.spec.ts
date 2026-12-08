import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

const order = (page: Page) => page.locator('[data-widget]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.widget));

test('painel: widgets por período, editar tamanho, tirar, recolocar e arrastar ficam salvos', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 1000 });
  await loginAdmin(page);
  const painel = page.getByTestId('painel');
  await expect(painel.getByText('Próximos agendamentos')).toBeVisible();
  await expect(painel.getByText('Vendas', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Este ano' }).click();
  await expect(page.getByRole('tab', { name: 'Este ano' })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Editar painel' }).click();
  await page.getByRole('button', { name: 'Tirar Estoque baixo' }).click();
  await page.getByRole('group', { name: 'Tamanho de Próximos agendamentos' }).getByRole('button', { name: 'p' }).click();

  // Arrasta "Sem resposta" para o lugar de "Hoje", com movimento contínuo.
  const from = (await page.locator('[data-widget="leads"]').boundingBox())!;
  const to = (await page.locator('[data-widget="hoje"]').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await page.mouse.up();
  expect((await order(page)).slice(0, 2)).toEqual(['leads', 'hoje']);

  await page.getByRole('button', { name: 'Concluído' }).click();
  await page.waitForTimeout(800); // o layout é salvo logo depois de mudar
  await page.reload();
  await expect(page.locator('[data-widget="hoje"]')).toBeVisible();
  await expect(page.locator('[data-widget="estoque"]')).toHaveCount(0);
  expect((await order(page)).slice(0, 2)).toEqual(['leads', 'hoje']);
  await expect(page.locator('[data-widget="agenda"]')).toHaveClass(/col-span-1/);

  await page.getByRole('button', { name: 'Editar painel' }).click();
  await page.getByRole('button', { name: 'Widget' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Estoque baixo/ }).click();
  await expect(page.locator('[data-widget="estoque"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Padrão' }).click();
  await page.getByRole('button', { name: 'Concluído' }).click();
  await expect(page.locator('[data-widget="hoje"]')).toBeVisible();
});
