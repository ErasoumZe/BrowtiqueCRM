import { expect, test, type Page } from '@playwright/test';

const menu = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name });

async function login(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

test('admin convida a Julya e controla o que ela vê', async ({ browser }) => {
  const adminPage = await (await browser.newContext()).newPage();
  await login(adminPage, 'loren@browtique.test', 'senha-e2e-123');

  await menu(adminPage, 'Usuárias').click();
  await adminPage.getByLabel('Nome').fill('Julya');
  await adminPage.getByLabel('E-mail').fill('julya@browtique.test');
  await adminPage.getByRole('button', { name: 'Cadastrar e gerar convite' }).click();
  const inviteUrl = (await adminPage.getByTestId('invite-url').textContent())!.trim();

  const julyaPage = await (await browser.newContext()).newPage();
  await julyaPage.goto(new URL(inviteUrl).pathname);
  await julyaPage.getByLabel('Nova senha').fill('senha-da-julya');
  await julyaPage.getByLabel('Repita a senha').fill('senha-da-julya');
  await julyaPage.getByRole('button', { name: 'Salvar e entrar' }).click();
  await expect(julyaPage.getByText('Você ainda não tem telas liberadas')).toBeVisible();
  await expect(menu(julyaPage, 'Agenda')).toHaveCount(0);

  await menu(adminPage, 'Permissões').click();
  const agendaSwitch = adminPage.getByRole('switch', { name: 'Agenda para Julya' });
  await agendaSwitch.click();
  await expect(agendaSwitch).toHaveAttribute('aria-checked', 'true');

  await julyaPage.reload();
  await menu(julyaPage, 'Agenda').click();
  await expect(julyaPage.getByRole('heading', { name: 'Agenda' })).toBeVisible();

  await agendaSwitch.click();
  await expect(agendaSwitch).toHaveAttribute('aria-checked', 'false');

  await julyaPage.reload();
  await expect(julyaPage.getByText('Você não tem acesso a esta tela.')).toBeVisible();
  await expect(menu(julyaPage, 'Agenda')).toHaveCount(0);
});
