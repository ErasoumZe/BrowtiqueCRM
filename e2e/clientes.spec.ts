import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('cadastra, busca sem acento, edita e avisa telefone repetido', async ({ page }) => {
  await loginAdmin(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();

  await page.getByRole('button', { name: 'Nova cliente' }).click();
  await page.getByLabel('Nome').fill('Joséfa Antônia');
  // Digitado sem pontuação: as máscaras formatam.
  await page.getByLabel('Telefone (WhatsApp)').pressSequentially('32981112233');
  await expect(page.getByLabel('Telefone (WhatsApp)')).toHaveValue('(32) 98111-2233');
  await page.getByLabel('Data de nascimento').pressSequentially('15031990');
  await expect(page.getByLabel('Data de nascimento')).toHaveValue('15/03/1990');
  await page.getByLabel('CPF (opcional)').pressSequentially('52998224725');
  await expect(page.getByLabel('CPF (opcional)')).toHaveValue('529.982.247-25');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.getByRole('heading', { name: 'Joséfa Antônia' })).toBeVisible();
  await expect(page.getByText('529.982.247-25')).toBeVisible();
  await expect(page.getByText(/15\/03\/1990 · \d+ anos/)).toBeVisible();

  await page.getByRole('main').getByRole('link', { name: 'Clientes', exact: true }).click();
  await page.getByRole('button', { name: 'Nova cliente' }).click();
  await page.getByLabel('Nome').fill('Outra Pessoa');
  await page.getByLabel('Telefone (WhatsApp)').fill('32 98111-2233');
  await page.getByLabel('Data de nascimento').fill('01/01/1985');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.getByText('Já existe uma cliente com este telefone.')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();

  await page.getByLabel('Buscar cliente').fill('josefa antonia');
  await page.getByRole('link', { name: /Joséfa Antônia/ }).click();
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Telefone (WhatsApp)').fill('(32) 98111-4455');
  await page.getByRole('button', { name: 'Salvar' }).click();
  // O telefone aparece no cabeçalho e na lista de dados.
  await expect(page.getByText('(32) 98111-4455').first()).toBeVisible();
});

test('importa planilha do WaSeller com resumo antes de gravar', async ({ page }) => {
  await loginAdmin(page);
  await page.goto('/clientes/importar');
  const csv = 'NOMES;NUMEROS\nCliente Importada Um;32977001100\nCliente Importada Dois;3297700-2200\nSem Telefone;\n';
  await page.locator('input[type=file]').setInputFiles({
    name: 'waseller.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv, 'utf8'),
  });
  await page.getByRole('button', { name: 'Ver resumo' }).click();
  await expect(page.getByText('clientes novas')).toBeVisible();
  await expect(page.getByText('Linha 4: Telefone inválido.')).toBeVisible();
  await page.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(page.getByText('2 clientes novas cadastradas')).toBeVisible();

  await page.getByRole('link', { name: 'Ver clientes' }).click();
  await page.getByLabel('Buscar cliente').fill('importada');
  await expect(page.getByText('2 clientes')).toBeVisible();
});
