import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('vouchers e indicação: entrega, cliente nova indicada e contagem na ficha e na aba Indicações', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const api = page.request;
  const suffix = String(Date.now()).slice(-4);

  // Preparo: uma profissional e a cliente que vai indicar.
  const service = await (await api.post('/api/services', { data: { name: `Design Ind ${suffix}`, durationMin: 40, priceCents: 5000 } })).json();
  await api.post('/api/professionals', { data: { name: `Yara ${suffix}`, serviceIds: [service.id] } });
  const maria = await (
    await api.post('/api/clients', { data: { name: `Maria Indica ${suffix}`, phone: `3299771${suffix}`, birthDate: '1990-01-01' } })
  ).json();

  // 1) Na ficha da Maria: entregar 3 vouchers, escolhendo quem entregou.
  await page.goto(`/clientes/${maria.id}`);
  await page.getByRole('button', { name: 'Entregar vouchers' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').selectOption({ label: `Yara ${suffix}` });
  await dialog.getByLabel('Quantidade').fill('3');
  await dialog.getByRole('button', { name: 'Registrar entrega' }).click();
  const resumo = page.getByLabel('Resumo das indicações');
  await expect(resumo.getByText('3', { exact: true })).toBeVisible();

  // 2) Cliente nova com a segmentação Voucher: aparece "Quem indicou" e a busca acha a Maria pelo final do telefone.
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('button', { name: 'Nova cliente' }).click();
  const name = `Bia Indicada ${suffix}`;
  await page.getByLabel('Nome').fill(name);
  await page.getByLabel('Telefone (WhatsApp)').pressSequentially(`3299772${suffix}`);
  await page.getByLabel('Data de nascimento').pressSequentially('05051995');
  await expect(page.getByLabel('Quem indicou (opcional)')).toHaveCount(0);
  await page.getByRole('button', { name: 'Nenhuma' }).click();
  await page.getByRole('radio', { name: 'Voucher' }).click();
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByLabel('Quem indicou (opcional)').fill(suffix);
  await page.getByRole('button', { name: new RegExp(`Maria Indica ${suffix}`) }).click();
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByRole('link', { name: `Maria Indica ${suffix}` })).toBeVisible();

  // 3) De volta à Maria: 3 vouchers, 1 indicada cadastrada, 0 vieram, e a Bia na lista.
  await page.getByRole('link', { name: `Maria Indica ${suffix}` }).click();
  await expect(page.getByLabel('Resumo das indicações')).toContainText('3vouchers entregues');
  await expect(page.getByLabel('Resumo das indicações')).toContainText('1indicada cadastrada');
  await expect(page.getByLabel('Resumo das indicações')).toContainText('0já vieram');
  await expect(page.getByText('ainda não veio')).toBeVisible();

  // 4) Aba Indicações em Clientes: a Maria no ranking e os vouchers da Yara.
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('tab', { name: 'Indicações' }).click();
  await expect(page.getByRole('link', { name: `Maria Indica ${suffix}` })).toBeVisible();
  await expect(page.getByLabel('Vouchers por profissional')).toContainText(`Yara ${suffix}`);
});
