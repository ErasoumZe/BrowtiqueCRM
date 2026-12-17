import { expect, test, type Page } from '@playwright/test';

/** Os "parecidos" do comparativo com o WhatsApp Web, cada um testado pela tela. */

async function login(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
  page.on('dialog', (d) => void d.accept());
}

let n = 0;
const uid = () => `${String(Date.now()).slice(-5)}${n++}`;
const hook = (page: Page, events: unknown[]) => page.request.post('/api/whatsapp/webhook/segredo-e2e', { data: events });
// Foto de verdade (1x1 PNG), para aparecer no visualizador.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function openConversation(page: Page, name: string) {
  await page.goto('/whatsapp');
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
}
const bubble = (page: Page, text: string) => page.locator('[id^="msg-"]', { hasText: text });
const options = async (page: Page, text: string) => {
  await bubble(page, text).hover();
  await bubble(page, text).getByRole('button', { name: 'Opções da mensagem' }).click();
};

test('reagir com qualquer emoji e encaminhar com o selo "Encaminhada"', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Reage ${id}`;
  await hook(page, [
    { kind: 'message', phone: `55329934${id.slice(-5)}`, contactName: `Outra ${id}`, providerMessageId: `r0-${id}`, text: 'Oi' },
    { kind: 'message', phone: `55329933${id.slice(-5)}`, contactName: name, providerMessageId: `r1-${id}`, text: 'Amei a sobrancelha' },
  ]);
  await openConversation(page, name);

  await options(page, 'Amei a sobrancelha');
  await page.getByRole('button', { name: 'Mais emojis para reagir' }).click();
  const picker = page.getByRole('dialog', { name: 'Emojis' });
  await picker.getByLabel('Pesquisar emoji').fill('fogo');
  await picker.getByRole('button', { name: /fogo/i }).first().click();
  await expect(bubble(page, 'Amei a sobrancelha').getByLabel(/Reações: 🔥/)).toBeVisible();

  await options(page, 'Amei a sobrancelha');
  await page.getByRole('menuitem', { name: 'Encaminhar' }).click();
  await page.getByRole('dialog').getByRole('checkbox').first().check();
  await page.getByRole('dialog').getByRole('button', { name: /Encaminhar/ }).last().click();
  await expect(page.getByText(/Encaminhada para 1 conversa/)).toBeVisible();

  // Mensagem encaminhada que a cliente mandou: aparece com o selo.
  await hook(page, [{ kind: 'message', phone: `55329933${id.slice(-5)}`, contactName: name, providerMessageId: `r2-${id}`, text: 'Olha essa promo', forwarded: true }]);
  await expect(bubble(page, 'Olha essa promo')).toContainText('Encaminhada');
});

test('fixar por 24h/7/30 dias, até 3, a barra passa de uma para a outra; a cliente fixou, aparece', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Fixa ${id}`;
  await hook(page, [
    { kind: 'message', phone: `55329922${id.slice(-5)}`, contactName: name, providerMessageId: `f1-${id}`, text: 'Primeira mensagem' },
    { kind: 'message', phone: `55329922${id.slice(-5)}`, contactName: name, providerMessageId: `f2-${id}`, text: 'Segunda mensagem' },
  ]);
  await openConversation(page, name);
  await options(page, 'Primeira mensagem');
  await page.getByRole('menuitem', { name: '7 dias' }).click();
  await expect(page.getByRole('button', { name: 'Mensagem fixada' })).toContainText('Primeira mensagem');

  // A cliente fixou a segunda pelo celular dela.
  await hook(page, [{ kind: 'pin', targetId: `f2-${id}`, seconds: 86400 }]);
  const bar = page.getByRole('button', { name: /Mensagem fixada 1 de 2/ });
  await expect(bar).toContainText('Segunda mensagem');
  await bar.click();
  await expect(page.getByRole('button', { name: /Mensagem fixada 2 de 2/ })).toContainText('Primeira mensagem');

  await options(page, 'Segunda mensagem');
  await page.getByRole('menuitem', { name: 'Desafixar' }).click();
  await expect(page.getByRole('button', { name: 'Mensagem fixada' })).toContainText('Primeira mensagem');
});

test('localização pelo menu de anexos e foto de "ver uma vez"', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Mapa ${id}`;
  await hook(page, [{ kind: 'message', phone: `55329911${id.slice(-5)}`, contactName: name, providerMessageId: `l1-${id}`, text: 'Onde fica?' }]);
  await openConversation(page, name);

  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Localização' }).click();
  await page.getByLabel(/cole um link do Google Maps/).fill('https://www.google.com/maps/place/Browtique/@-21.7615,-43.3496,17z');
  await expect(page.getByText('📍 -21.7615, -43.3496')).toBeVisible();
  await page.getByRole('button', { name: 'Enviar localização' }).click();
  await expect(bubble(page, 'Rua Halfeld')).toBeVisible();

  await page.locator('input[type="file"]').first().setInputFiles({ name: 'surpresa.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
  await page.getByLabel(/Ver uma vez/).check();
  await page.getByLabel('Mensagem', { exact: true }).press('Enter');
  await expect(page.getByText('Visualização única')).toBeVisible();
});

test('visualizador de fotos (setas, Esc) e abas Mídia / Documentos / Links do painel', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Fotos ${id}`;
  const phone = `55329900${id.slice(-5)}`;
  await hook(page, [
    { kind: 'message', phone, contactName: name, providerMessageId: `v1-${id}`, at: new Date(Date.now() - 120_000).toISOString(), text: 'antes', media: { type: 'imagem', mime: 'image/png', base64: PNG } },
    { kind: 'message', phone, contactName: name, providerMessageId: `v2-${id}`, at: new Date(Date.now() - 60_000).toISOString(), text: 'depois', media: { type: 'imagem', mime: 'image/png', base64: PNG } },
    { kind: 'message', phone, contactName: name, providerMessageId: `v3-${id}`, text: 'meu site https://exemplo.com.br/x' },
  ]);
  await openConversation(page, name);
  await page.getByRole('button', { name: 'Abrir foto' }).first().click();
  const viewer = page.getByRole('dialog', { name: 'Fotos e vídeos da conversa' });
  await expect(viewer.getByText('1 de 2')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByText('2 de 2')).toBeVisible();
  await expect(viewer.getByText('depois')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();

  await page.getByRole('button', { name: 'Dados do contato' }).first().click();
  await page.getByRole('button', { name: /Mídia, links e documentos/ }).click();
  await expect(page.getByRole('tab', { name: 'Mídia' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('complementary', { name: 'Mídia, links e documentos' }).getByRole('button', { name: 'Abrir foto' })).toHaveCount(2);
  await page.getByRole('tab', { name: 'Links' }).click();
  await expect(page.getByRole('link', { name: 'exemplo.com.br/x', exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Documentos' }).click();
  await expect(page.getByText('Nenhum documento.')).toBeVisible();
});

test('busca acha mensagem antiga fora da tela; mídia do histórico baixa ao pedir; o que mudou no celular aparece', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Busca ${id}`;
  const phone = `55329888${id.slice(-5)}`;
  const old = new Date(Date.now() - 30 * 86400_000).toISOString();
  await hook(page, [
    { kind: 'message', phone, contactName: name, providerMessageId: `b0-${id}`, text: 'quero fazer henna antiga', at: old },
    { kind: 'message', phone, contactName: name, providerMessageId: `b1-${id}`, text: '', type: 'imagem', history: true, mediaRef: PNG, at: old },
    ...Array.from({ length: 60 }, (_, i) => ({ kind: 'message', phone, contactName: name, providerMessageId: `b${i + 2}-${id}`, text: `recado ${i}` })),
  ]);
  await openConversation(page, name);
  await expect(bubble(page, 'quero fazer henna antiga')).toHaveCount(0);
  await page.getByRole('button', { name: 'Buscar na conversa' }).click();
  await page.getByLabel('Buscar nesta conversa').fill('henna');
  await expect(page.getByText('1 de 1')).toBeVisible();
  await expect(bubble(page, 'quero fazer henna antiga')).toBeVisible();

  // Foto antiga (histórico): baixa quando a equipe pede.
  await page.getByRole('button', { name: /Baixar foto \(mensagem antiga\)/ }).click();
  await expect(page.getByRole('button', { name: /Baixar foto/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Abrir foto' })).toBeVisible();

  // No celular do studio fixaram a conversa e puseram estrela na mensagem.
  await hook(page, [
    { kind: 'chat', phone, pinned: true },
    { kind: 'star', targetId: `b0-${id}`, starred: true },
  ]);
  await expect(bubble(page, 'quero fazer henna antiga').getByLabel('Favoritada')).toBeVisible();
  await expect(page.getByRole('link', { name: new RegExp(name) }).getByLabel('Fixada')).toBeVisible();
  // Desfixa de novo pelo "celular" (fixada fica no topo e mudaria a conta dos outros testes da lista).
  await hook(page, [{ kind: 'chat', phone, pinned: false }]);
  await expect(page.getByRole('link', { name: new RegExp(name) }).getByLabel('Fixada')).toHaveCount(0);
});
