import { expect, test, type Page } from '@playwright/test';

/** Cada função nova do chat (comparativo com o WhatsApp Web), testada pela tela. */

async function login(page: Page) {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/login');
  await page.getByLabel('E-mail').fill('loren@browtique.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-e2e-123');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: /Bom dia|Boa tarde|Boa noite/ })).toBeVisible();
  // window.confirm (apagar, bloquear…) é aceito.
  page.on('dialog', (d) => void d.accept());
}

let n = 0;
const uid = () => `${String(Date.now()).slice(-5)}${n++}`;
/** O que chega do WhatsApp (pelo webhook de teste). */
const hook = (page: Page, events: unknown[]) => page.request.post('/api/whatsapp/webhook/segredo-e2e', { data: events });
const AUDIO = Buffer.from('OggS-audio-de-teste').toString('base64');
const MP4 = Buffer.from('mp4-de-teste').toString('base64');

async function openConversation(page: Page, name: string) {
  await page.goto('/whatsapp');
  await page.getByRole('link', { name: new RegExp(name) }).click();
  await expect(page.getByRole('heading', { name: 'WhatsApp' })).toBeVisible();
}
const menu = async (page: Page) => page.getByRole('button', { name: 'Mais opções' }).click();
const bubble = (page: Page, text: string) => page.locator('[id^="msg-"]', { hasText: text });

test('grupo: aparece no filtro Grupos, com quem mandou e sem funil', async ({ page }) => {
  await login(page);
  const id = uid();
  await hook(page, [
    { kind: 'message', group: `1203${id}@g.us`, phone: '5532988391123', contactName: 'Julya', providerMessageId: `g1-${id}`, text: 'Bom dia, meninas!' },
    { kind: 'message', group: `1203${id}@g.us`, phone: '5532999990000', contactName: 'Elisangela', providerMessageId: `g2-${id}`, text: 'Hoje tem 5 clientes' },
  ]);
  await page.goto('/whatsapp');
  await page.getByRole('tab', { name: 'Grupos' }).click();
  const row = page.getByRole('link', { name: new RegExp(`Grupo 1203`) }).first();
  await expect(row.getByLabel('Grupo')).toBeVisible();
  await expect(row).toContainText('Elisangela: Hoje tem 5 clientes');
  await row.click();
  await expect(page.getByText('Grupo', { exact: true })).toBeVisible();
  await expect(bubble(page, 'Bom dia, meninas!')).toContainText('Julya');
  await expect(bubble(page, 'Hoje tem 5 clientes')).toContainText('Elisangela');
  await expect(page.getByText('Atendimento:')).toBeHidden(); // sem barra do funil
});

test('cliente edita, fica online e "visto por último"; divisória de não lidas', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Pres ${id}`;
  await hook(page, [
    { kind: 'message', phone: `55329977${id.slice(-5)}`, contactName: name, providerMessageId: `p1-${id}`, text: 'Quero às 14h' },
    { kind: 'message', phone: `55329977${id.slice(-5)}`, contactName: name, providerMessageId: `p2-${id}`, text: 'Pode ser?' },
  ]);
  await openConversation(page, name);
  await expect(page.getByText('2 mensagens não lidas')).toBeVisible();
  await hook(page, [{ kind: 'edit', targetId: `p1-${id}`, text: 'Quero às 15h' }]);
  await expect(bubble(page, 'Quero às 15h')).toContainText('editada');
  await hook(page, [{ kind: 'presence', phone: `55329977${id.slice(-5)}`, typing: false, online: true }]);
  await expect(page.getByText('online', { exact: true })).toBeVisible();
  await hook(page, [{ kind: 'presence', phone: `55329977${id.slice(-5)}`, typing: false, online: false, lastSeen: new Date().toISOString() }]);
  await expect(page.getByText(/visto por último hoje às/)).toBeVisible();
});

test('áudio: velocidade 1x/1,5x/2x e transcrição; GIF recebido toca com selo', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Audio ${id}`;
  const phone = `55329966${id.slice(-5)}`;
  await hook(page, [
    { kind: 'message', phone, contactName: name, providerMessageId: `a1-${id}`, text: '', media: { type: 'audio', mime: 'audio/ogg', base64: AUDIO } },
  ]);
  await openConversation(page, name);
  const speed = page.getByRole('button', { name: /Velocidade do áudio/ });
  await expect(speed).toHaveText('1x');
  await speed.click();
  await expect(speed).toHaveText('1,5x');
  await speed.click();
  await expect(speed).toHaveText('2x');
  await page.getByRole('button', { name: 'Transcrever' }).click();
  await expect(page.getByText('“Oi, queria marcar henna no sábado”')).toBeVisible();
  // GIF chega depois (o arquivo de teste não é um vídeo de verdade e mexe no tamanho da tela).
  await hook(page, [{ kind: 'message', phone, contactName: name, providerMessageId: `a2-${id}`, text: '', gif: true, media: { type: 'video', mime: 'video/mp4', base64: MP4 } }]);
  await expect(page.getByText('GIF', { exact: true })).toBeVisible();
});

test('link com prévia, enquete, GIF enviado, apagar para mim e ir para uma data', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Msg ${id}`;
  await hook(page, [{ kind: 'message', phone: `55329955${id.slice(-5)}`, contactName: name, providerMessageId: `m1-${id}`, text: 'Oi!' }]);
  await openConversation(page, name);
  const box = page.getByLabel('Mensagem', { exact: true });

  // Link: vira clicável e ganha a prévia.
  await box.fill('Veja https://browtique.com.br/agenda');
  await box.press('Enter');
  await expect(page.getByRole('link', { name: 'https://browtique.com.br/agenda', exact: true })).toBeVisible();
  await expect(page.getByText('Prévia simulada')).toBeVisible();

  // Enquete pelo menu de anexos.
  await page.getByRole('button', { name: 'Anexar arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Enquete' }).click();
  await page.getByLabel('Pergunta').fill('Qual dia?');
  await page.getByLabel('Opção 1').fill('Sexta');
  await page.getByLabel('Opção 2').fill('Sábado');
  await page.getByRole('button', { name: 'Enviar enquete' }).click();
  await expect(page.getByText('Qual dia?')).toBeVisible();

  // Vídeo enviado como GIF.
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'dança.mp4', mimeType: 'video/mp4', buffer: Buffer.from('mp4') });
  await page.getByLabel('Enviar como GIF (toca sozinho, sem som)').check();
  await box.press('Enter');
  await expect(page.getByText('GIF', { exact: true })).toBeVisible();

  // Apagar para mim.
  await bubble(page, 'Oi!').getByRole('button', { name: 'Opções da mensagem' }).click();
  await page.getByRole('menuitem', { name: 'Apagar para mim' }).click();
  await expect(bubble(page, 'Oi!')).toHaveCount(0);

  // Ir para uma data (hoje).
  await page.getByRole('button', { name: 'Buscar na conversa' }).click();
  await page.getByLabel('Ir para a data').fill(new Date().toISOString().slice(0, 10));
  await expect(page.getByText('Nenhuma mensagem nessa data.')).toBeHidden();
});

test('temporárias, bloquear/desbloquear, limpar e apagar conversa', async ({ page }) => {
  await login(page);
  const id = uid();
  const name = `Cliente Conv ${id}`;
  await hook(page, [{ kind: 'message', phone: `55329944${id.slice(-5)}`, contactName: name, providerMessageId: `c1-${id}`, text: 'Mensagem para limpar' }]);
  await openConversation(page, name);

  await menu(page);
  await page.getByRole('button', { name: '24 horas' }).click();
  await expect(page.getByLabel('Mensagens temporárias ligadas')).toBeVisible();

  await menu(page);
  await page.getByRole('menuitem', { name: 'Bloquear' }).click();
  await expect(page.getByText('Contato bloqueado: ele não consegue mandar mensagem.')).toBeVisible();
  await page.getByRole('button', { name: 'Desbloquear' }).click();
  await expect(page.getByLabel('Mensagem', { exact: true })).toBeVisible();

  await menu(page);
  await page.getByRole('menuitem', { name: 'Limpar conversa' }).click();
  await expect(bubble(page, 'Mensagem para limpar')).toHaveCount(0);

  await menu(page);
  await page.getByRole('menuitem', { name: 'Apagar conversa' }).click();
  await expect(page).toHaveURL(/\/whatsapp$/);
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
});

test('mais de 100 conversas: "Carregar mais conversas"', async ({ page }) => {
  await login(page);
  const id = uid();
  const events = Array.from({ length: 105 }, (_, i) => ({
    kind: 'message',
    phone: `553291${String(i).padStart(3, '0')}${id.slice(-4)}`,
    contactName: `Lote ${id} ${i}`,
    providerMessageId: `lote-${id}-${i}`,
    text: 'oi',
  }));
  await hook(page, events);
  await page.goto('/whatsapp');
  const rows = page.getByRole('link', { name: new RegExp(`Lote ${id} `) });
  await expect(rows).toHaveCount(100);
  await page.getByRole('button', { name: 'Carregar mais conversas' }).click();
  await expect(rows).toHaveCount(105);
});
