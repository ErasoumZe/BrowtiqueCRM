import { expect, test, type Page } from '@playwright/test';

// Fluxo completo do dia a dia do studio, com o que entrou em 15/12:
// cliente nova azul → horário no aniversário (amarelo 🎂) → pedir confirmação → a cliente responde "1"
// no WhatsApp (simulado) → Confirmado → Atendido → vira "Cliente do studio" (rosa) → linha do tempo,
// resumo e período na ficha → abas de clientes → cores automáticas → convite → "esqueci a senha".

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
}

/** Data de São Paulo daqui a `days` dias, YYYY-MM-DD. */
const spDate = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

test('fluxo completo: da cliente nova ao atendimento, com confirmação pelo WhatsApp', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1400, height: 900 });
  await loginAdmin(page);
  const api = page.request;
  const suffix = String(Date.now()).slice(-4);
  const day = spDate(2);
  const [, mm, dd] = day.split('-');

  // Preparo pela API (já coberto em outros testes): serviço com retorno, profissional e expediente.
  const service = await (
    await api.post('/api/services', { data: { name: `Design Fluxo ${suffix}`, durationMin: 40, priceCents: 6500, returnDays: 20 } })
  ).json();
  const prof = await (await api.post('/api/professionals', { data: { name: `Rita ${suffix}`, serviceIds: [service.id] } })).json();
  const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start: '08:00', end: '20:00' }));
  expect((await api.put('/api/hours/studio', { data: week })).ok()).toBe(true);
  expect((await api.put(`/api/professionals/${prof.id}/hours`, { data: week })).ok()).toBe(true);
  // As automações só enviam na janela de envio (08:00–20:00): no banco de teste ela fica o dia todo,
  // para o teste não depender da hora em que roda.
  const settings = await (await api.get('/api/automations/settings')).json();
  expect((await api.put('/api/automations/settings', { data: { ...settings, windowStart: '00:00', windowEnd: '23:59' } })).ok()).toBe(true);

  // 1) Cliente nova pela tela: já vem azul ("Cliente nova"), com endereço e observação.
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('button', { name: 'Nova cliente' }).click();
  const name = `Bruna Fluxo ${suffix}`;
  await page.getByLabel('Nome').fill(name);
  await page.getByLabel('Telefone (WhatsApp)').pressSequentially(`3298877${suffix}`);
  await page.getByLabel('Data de nascimento').pressSequentially(`${dd}${mm}1994`);
  await page.getByLabel('Endereço (opcional)').fill('Rua Halfeld, 525');
  await page.getByLabel('Observação (opcional)').fill('Prefere horário de manhã');
  await expect(page.getByRole('radio', { name: 'Cliente nova' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Cadastrar' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByText('Rua Halfeld, 525')).toBeVisible();
  await expect(page.getByText('Prefere horário de manhã')).toBeVisible();
  await expect(page.getByText('Cliente nova', { exact: true })).toBeVisible();
  const clientId = page.url().split('/clientes/')[1]!;

  // 2) Horário no dia do aniversário dela: o cartão vem amarelo e com 🎂.
  const appt = await (
    await api.post('/api/appointments', { data: { clientId, professionalId: prof.id, serviceId: service.id, date: day, time: '10:00' } })
  ).json();
  expect(appt.client.birthday).toBe(true);
  await page.getByRole('navigation').getByRole('link', { name: 'Agenda' }).click();
  await page.getByLabel('Data', { exact: true }).fill(day);
  const card = page.getByRole('button', { name: new RegExp(`10:00 às 10:40: ${name} \\(aniversário\\)`) }).filter({ visible: true }).first();
  await expect(card).toBeVisible();

  // 3) Pedir confirmação pelo horário.
  await card.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Pedir confirmação (Sim/Não)' }).click();
  await page.keyboard.press('Escape');

  // 4) A mensagem sai em até ~10 s; a cliente responde "1" (Sim) pelo WhatsApp.
  await page.getByRole('navigation').getByRole('link', { name: 'WhatsApp' }).click();
  const row = page.getByRole('link', { name: new RegExp(name) });
  await expect(row).toBeVisible({ timeout: 45_000 });
  await row.click();
  await expect(page.getByText(/Podemos confirmar/).last()).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Simular recebida' }).click();
  const sim = page.getByRole('dialog');
  await sim.getByLabel('Telefone').pressSequentially(`3298877${suffix}`);
  await sim.getByLabel('Mensagem').fill('1');
  await sim.getByRole('button', { name: 'Receber mensagem' }).click();
  await expect(page.getByText(/Horário confirmado/).last()).toBeVisible({ timeout: 30_000 });

  // 5) Na agenda ficou Confirmado; a equipe marca Atendido.
  await page.getByRole('navigation').getByRole('link', { name: 'Agenda' }).click();
  await page.getByLabel('Data', { exact: true }).fill(day);
  const confirmed = page.getByRole('button', { name: new RegExp(`10:00 às 10:40: ${name}.*Confirmado`) }).filter({ visible: true }).first();
  await expect(confirmed).toBeVisible();
  await confirmed.click();
  await dialog.getByRole('button', { name: 'Atendido', exact: true }).click();
  await expect(page.getByRole('button', { name: new RegExp(`10:00 às 10:40: ${name}.*Atendido`) }).filter({ visible: true }).first()).toBeVisible();

  // 6) Ficha: virou "Cliente do studio", resumo, valor, período e linha do tempo com a resposta da cliente.
  await page.goto(`/clientes/${clientId}`);
  await expect(page.getByText('Cliente do studio', { exact: true })).toBeVisible();
  const resumo = page.getByLabel('Resumo dos horários');
  await expect(resumo.getByText('atendimentos')).toBeVisible();
  await expect(page.getByText(`Gasto em ${day.slice(0, 4)}`)).toBeVisible();
  await expect(page.getByText('R$ 65,00').first()).toBeVisible();
  await page.getByRole('button', { name: 'Mensal' }).click();
  await expect(page.getByText('1 horário', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: new RegExp(`Design Fluxo ${suffix}`) }).click();
  const timeline = page.getByRole('list', { name: 'Linha do tempo do horário' });
  await expect(timeline.getByText('Agendado')).toBeVisible();
  await expect(timeline.getByText(/Confirmado/)).toBeVisible();
  await expect(timeline.getByText(/pela cliente, no WhatsApp/)).toBeVisible();
  await expect(timeline.getByText(/Atendido/)).toBeVisible();
  await expect(timeline.getByText(/por Loren/).last()).toBeVisible();

  // 7) Abas de clientes: ela aparece nas aniversariantes do mês.
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('tab', { name: 'Aniversariantes' }).click();
  await page.getByLabel('Mês').selectOption(String(Number(mm)));
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  // Parabéns à mão: da aba para a ficha, e o WhatsApp abre com a mensagem de aniversário já escrita.
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await page.getByRole('button', { name: 'Parabéns no WhatsApp' }).click();
  await expect(page.getByLabel('Mensagem', { exact: true })).toHaveValue(/Hoje é o seu aniversário/);
  await page.getByRole('navigation').getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('tab', { name: 'Retornos' }).click();
  await expect(page.getByText(/retorno sugerido de cada serviço/)).toBeVisible();
  await page.getByRole('tab', { name: 'Sumidas' }).click();
  await expect(page.getByText(/não vêm há algum tempo/)).toBeVisible();

  // 8) Cores automáticas não têm lixeira.
  await page.getByRole('tab', { name: 'Todas' }).click();
  await page.getByRole('button', { name: 'Nova cliente' }).click();
  await page.getByRole('button', { name: 'Editar cores' }).click();
  await expect(page.getByText('automática')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Tirar Cliente nova' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // 9) Serviço mostra o retorno sugerido.
  await page.getByRole('navigation').getByRole('link', { name: 'Serviços e horários' }).click();
  await expect(page.getByText(/retorno em 20 dias/).first()).toBeVisible();

  // 10) Convite de usuária: sem e-mail configurado aqui, a tela mostra o link para copiar.
  await page.getByRole('navigation').getByRole('link', { name: 'Usuárias' }).click();
  await page.getByLabel('Nome').fill(`Equipe ${suffix}`);
  await page.getByLabel('E-mail').fill(`equipe${suffix}@browtique.test`);
  await page.getByRole('button', { name: 'Cadastrar e gerar convite' }).click();
  await expect(page.getByText('Envie este link para a pessoa criar a senha.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reenviar convite' }).first()).toBeVisible();

  // 11) Esqueci a senha (sem e-mail configurado): orienta a pedir à administradora.
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByRole('button', { name: 'Esqueceu a senha?' }).click();
  await page.getByRole('button', { name: 'Enviar link' }).click();
  await expect(page.getByText(/Enviar link de nova senha/)).toBeVisible();
});
