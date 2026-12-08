import { expect, test, type Page } from '@playwright/test';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('cadastra a chave Pix, cobra pelo chat e, ao marcar recebido, entra no caixa', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const suffix = String(Date.now()).slice(-4);

  // 1) Chave Pix do studio no caixa.
  await page.getByRole('navigation').getByRole('link', { name: 'Caixa' }).click();
  await page.getByRole('button', { name: 'Chave Pix' }).click();
  const pix = page.getByRole('dialog');
  await pix.getByLabel('Chave', { exact: true }).pressSequentially('32999990000');
  await pix.getByLabel('Nome do recebedor').fill('Loren Freitas');
  await pix.getByRole('button', { name: 'Salvar chave Pix' }).click();
  await expect(pix).toBeHidden();

  // 2) Cliente escreve; a atendente cobra com Pix.
  await page.goto('/whatsapp');
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3299555${suffix}`);
  await sim.getByLabel('Nome no WhatsApp (opcional)').fill(`Duda ${suffix}`);
  await sim.getByLabel('Mensagem').fill('Posso pagar o sinal?');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();
  await page.getByRole('link', { name: new RegExp(`Duda ${suffix}`) }).click();

  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Cobrar com Pix' }).click();
  const charge = page.getByRole('dialog');
  await charge.getByLabel('Descrição').fill('Sinal da micropigmentação');
  await charge.getByLabel('Valor', { exact: true }).pressSequentially('15000');
  await charge.getByRole('button', { name: /Enviar cobrança/ }).click();

  // QR Code (imagem) + código copia e cola na conversa, e a faixa "aguardando".
  await expect(page.getByRole('img', { name: /Segue o Pix para/ })).toBeVisible();
  await expect(page.getByText(/^000201/).first()).toBeVisible();
  await expect(page.getByText('Sinal da micropigmentação').last()).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Recebido' }).click();
  await expect(page.getByText(/Pagamento confirmado ✅/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recebido' })).toBeHidden();

  // 3) Lançado no caixa como Pix.
  await page.getByRole('navigation').getByRole('link', { name: 'Caixa' }).click();
  await expect(page.getByText('Pix pelo WhatsApp: Sinal da micropigmentação')).toBeVisible();
});
