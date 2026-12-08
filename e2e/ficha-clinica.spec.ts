import { expect, test, type Page } from '@playwright/test';

// PNG 1x1 válido, para o navegador conseguir exibir a foto.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('anamnese, autorização de imagem e foto protegida', async ({ page, browser }) => {
  await loginAdmin(page);
  const created = await page.request.post('/api/clients', {
    data: { name: 'Cliente da Ficha', phone: '(32) 97111-0000', birthDate: '1992-03-15' },
  });
  expect(created.ok()).toBe(true);

  await page.getByRole('navigation').getByRole('link', { name: 'Ficha clínica' }).click();
  await page.getByLabel('Buscar cliente').fill('ficha');
  await page.getByRole('link', { name: /Cliente da Ficha/ }).click();
  await expect(page.getByRole('heading', { name: 'Cliente da Ficha' })).toBeVisible();

  // Autorização de imagem
  await page.getByRole('switch', { name: 'Autorização de uso de imagem' }).click();
  await expect(page.getByText(/Autorizada em/)).toBeVisible();

  // Anamnese: tudo "Não", alergia "Sim" com detalhe, e a cliente confirma
  await page.getByRole('button', { name: 'Nova anamnese' }).click();
  await expect(page.getByRole('button', { name: 'Salvar anamnese' })).toBeVisible();
  const groups = page.getByRole('group');
  const count = await groups.count();
  for (let i = 0; i < count; i++) {
    const group = groups.nth(i);
    if ((await group.getByText('Não', { exact: true }).count()) > 0) {
      await group.getByText(i === 0 ? 'Sim' : 'Não', { exact: true }).click();
    }
  }
  await page.getByLabel(/Detalhe: Tem alergia/).fill('Lidocaína');
  await page.getByLabel('Confirmo que as respostas acima são verdadeiras.').check();
  await page.getByRole('button', { name: 'Salvar anamnese' }).click();
  await expect(page.getByText('preenchida por Loren')).toBeVisible();
  await page.getByText('preenchida por Loren').click();
  await expect(page.getByText('Sim · Lidocaína')).toBeVisible();

  // Foto
  await page.getByLabel('Foto', { exact: true }).setInputFiles({ name: 'antes.png', mimeType: 'image/png', buffer: PNG });
  await page.getByRole('button', { name: 'Enviar foto' }).click();
  const img = page.getByRole('img', { name: 'Foto de antes' });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);

  // Sem login, a foto não abre
  const src = await img.getAttribute('src');
  const anon = await browser.newContext({ baseURL: 'http://localhost:5173' });
  const res = await anon.request.get(src!);
  expect(res.status()).toBe(401);
  await anon.close();
});
