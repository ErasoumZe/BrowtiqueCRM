import { expect, test, type Page } from '@playwright/test';

// 15/12/2026 é uma terça-feira.
const DAY = '2026-12-15';

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

const menu = (page: Page, name: string) => page.getByRole('navigation').getByRole('link', { name });

test('configura o studio, marca, recusa conflito e registra no histórico', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);

  // Serviço
  await menu(page, 'Serviços e horários').click();
  await page.getByRole('button', { name: 'Novo serviço' }).click();
  await page.getByLabel('Nome do serviço').fill('Design de sobrancelhas');
  await page.getByLabel('Duração (minutos)').fill('40');
  await page.getByLabel('Preço no dinheiro/Pix (R$)').fill('65,00');
  await page.getByRole('button', { name: 'Salvar serviço' }).click();
  await expect(page.getByText('40 min · R$ 65,00')).toBeVisible();

  // Profissional
  await page.getByRole('tab', { name: 'Profissionais' }).click();
  await page.getByRole('button', { name: 'Nova profissional' }).click();
  await page.getByLabel('Nome', { exact: true }).fill('Yara');
  await page.getByText('Design de sobrancelhas', { exact: true }).click();
  await page.getByRole('button', { name: 'Salvar profissional' }).click();
  await expect(page.getByText('Yara', { exact: true })).toBeVisible();

  // Expediente do studio e da Yara: terça das 09:00 às 18:00
  await page.getByRole('tab', { name: 'Horários' }).click();
  await page.getByLabel('Terça').check();
  await page.getByRole('button', { name: 'Salvar horários' }).click();
  await expect(page.getByText('Horários salvos.')).toBeVisible();
  await page.getByLabel('Horário de').selectOption({ label: 'Yara' });
  await page.getByLabel('Terça').check();
  await page.getByRole('button', { name: 'Salvar horários' }).click();
  await expect(page.getByText('Horários salvos.')).toBeVisible();

  // Marca 10:00 com cliente nova
  await menu(page, 'Agenda').click();
  await page.getByLabel('Data', { exact: true }).fill(DAY);
  await page.getByRole('button', { name: `Marcar com Yara em ${DAY} às 10:00` }).click({ force: true });
  await page.getByRole('button', { name: 'Cadastrar cliente nova' }).click();
  await page.getByLabel('Nome da cliente').fill('Cliente da Agenda');
  await page.getByLabel('Telefone da cliente').fill('(32) 97000-1234');
  await page.getByLabel('Nascimento da cliente').fill('20/08/1993');
  await page.getByLabel('Serviço', { exact: true }).selectOption({ label: 'Design de sobrancelhas (40 min)' });
  // A duração vem do serviço e pode ser mudada na hora.
  await expect(page.getByLabel('Termina às')).toHaveValue('10:40');
  await page.getByRole('group', { name: 'Duração' }).getByRole('button', { name: '1h', exact: true }).click();
  await expect(page.getByLabel('Termina às')).toHaveValue('11:00');
  await page.getByRole('group', { name: 'Duração' }).getByRole('button', { name: /40 min · padrão/ }).click();
  await expect(page.getByLabel('Termina às')).toHaveValue('10:40');
  await page.getByRole('button', { name: 'Marcar horário' }).click();
  const card = page.getByRole('button', { name: /10:00 às 10:40: Cliente da Agenda/ });
  await expect(card).toBeVisible();

  // Tentativa sobreposta às 10:20
  await page.getByRole('button', { name: 'Novo horário' }).click();
  await page.getByLabel('Cliente', { exact: true }).fill('Cliente da');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Cliente da Agenda/ }).click();
  await dialog.getByLabel('Profissional', { exact: true }).selectOption({ label: 'Yara' });
  await dialog.getByLabel('Serviço', { exact: true }).selectOption({ label: 'Design de sobrancelhas (40 min)' });
  await dialog.getByLabel('Data', { exact: true }).fill(DAY);
  await dialog.getByLabel('Horário').fill('10:20');
  await dialog.getByRole('button', { name: 'Marcar horário' }).click();
  await expect(page.getByText('A Yara já tem cliente das 10:00 às 10:40.')).toBeVisible();
  await page.getByRole('button', { name: 'Fechar' }).click();

  // Marca como atendido e confere o histórico da cliente
  await card.click();
  await dialog.getByRole('button', { name: 'Atendido' }).click();
  const done = page.getByRole('button', { name: /10:00 às 10:40: Cliente da Agenda, .*Atendido/ });
  await expect(done).toBeVisible();
  await done.click();
  await dialog.getByRole('link', { name: 'Cliente da Agenda' }).click();
  await expect(page.getByText('Último atendimento: Design de sobrancelhas em 15/12/2026')).toBeVisible();
});
