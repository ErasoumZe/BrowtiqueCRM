import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../src/db/db';
import { createResendMailer, type EmailMessage, type Mailer } from '../src/modules/email/mailer';
import { inviteEmail } from '../src/modules/email/templates';
import { loginAs, makeTestApp, seedUser, testConfig } from './helpers';

let app: FastifyInstance;
let db: Db;
let admin: string;
let sent: EmailMessage[];
let fail: boolean;

const fakeMailer: Mailer = async (msg) => {
  if (fail) throw new Error('fora do ar');
  sent.push(msg);
};

beforeEach(async () => {
  sent = [];
  fail = false;
  ({ app, db } = await makeTestApp(testConfig, undefined, null, fakeMailer));
  await seedUser(db, { name: 'José Henrique', email: 'jose@browtique.test', role: 'admin' });
  admin = await loginAs(app, 'jose@browtique.test');
});
afterEach(async () => {
  await app.close();
  await db.close();
});

describe('convite por e-mail', () => {
  it('ao cadastrar, manda o convite com o link para criar a senha', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Loren Freitas', email: 'loren@browtique.test', role: 'admin' },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.emailSent).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('loren@browtique.test');
    expect(sent[0]!.subject).toContain('Browtique');
    expect(sent[0]!.html).toContain(body.inviteUrl);
    expect(sent[0]!.html).toContain('Olá, Loren!');
    expect(sent[0]!.html).toContain('http://app.test/email-logo.png');
    expect(sent[0]!.text).toContain(body.inviteUrl);
  });

  it('se o e-mail falhar, a usuária é criada e o link continua na tela', async () => {
    fail = true;
    const res = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { cookie: admin },
      payload: { name: 'Julya', email: 'julya@browtique.test', role: 'user' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ emailSent: false });
    expect(res.json().inviteUrl).toMatch(/\/convite\//);
  });

  it('o link de senha gerado pela administradora também vai por e-mail', async () => {
    const id = await seedUser(db, { name: 'Yara', email: 'yara@browtique.test' });
    const res = await app.inject({ method: 'POST', url: `/api/users/${id}/reset-link`, headers: { cookie: admin } });
    expect(res.json()).toMatchObject({ emailSent: true });
    expect(sent[0]!.subject).toContain('nova senha');
    expect(sent[0]!.html).toContain(res.json().inviteUrl);
  });

  it('o nome vai escapado no HTML', () => {
    const msg = inviteEmail({ appUrl: 'http://x', to: 'a@b.c', name: '<b>Eva</b>', url: 'http://x/convite/t', hours: 72 });
    expect(msg.html).not.toContain('<b>Eva');
    expect(msg.html).toContain('&lt;b&gt;Eva');
  });
});

describe('esqueci a senha', () => {
  it('manda o link para quem tem acesso e responde igual para e-mail desconhecido', async () => {
    const ok = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'JOSE@browtique.test' } });
    expect(ok.statusCode).toBe(204);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('jose@browtique.test');
    const url = sent[0]!.text.match(/http:\/\/app\.test\/convite\/[\w-]+/)![0];

    const unknown = await app.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'ninguem@browtique.test' } });
    expect(unknown.statusCode).toBe(204);
    expect(sent).toHaveLength(1);

    const accept = await app.inject({
      method: 'POST',
      url: '/api/auth/accept-invite',
      payload: { token: url.split('/convite/')[1], password: 'senha-nova-123' },
    });
    expect(accept.statusCode).toBe(200);
  });

  it('sem e-mail configurado avisa para pedir à administradora', async () => {
    const { app: semEmail, db: db2 } = await makeTestApp();
    const res = await semEmail.inject({ method: 'POST', url: '/api/auth/forgot-password', payload: { email: 'a@b.com' } });
    expect(res.statusCode).toBe(503);
    expect(res.json().code).toBe('email_off');
    await semEmail.close();
    await db2.close();
  });
});

describe('Resend', () => {
  it('chama a API com a chave e o remetente', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response('{"id":"1"}', { status: 200 });
    }) as unknown as typeof fetch;
    const mailer = createResendMailer({ resendApiKey: 're_teste', from: 'Browtique <oi@x.com>' }, fakeFetch);
    await mailer({ to: 'a@b.com', subject: 'Oi', html: '<p>oi</p>', text: 'oi' });
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer re_teste');
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ from: 'Browtique <oi@x.com>', to: ['a@b.com'] });
  });

  it('erro da Resend vira exceção', async () => {
    const fakeFetch = (async () => new Response('domínio não verificado', { status: 403 })) as unknown as typeof fetch;
    const mailer = createResendMailer({ resendApiKey: 'k', from: 'f' }, fakeFetch);
    await expect(mailer({ to: 'a@b.com', subject: 's', html: 'h', text: 't' })).rejects.toThrow(/403/);
  });
});

describe('Gmail provisório', () => {
  it('liga com GMAIL_USER e a senha de app (sem espaços); a Resend tem prioridade', async () => {
    const { loadConfig } = await import('../src/config');
    const gmailOnly = loadConfig({ GMAIL_USER: 'eu@gmail.com', GMAIL_APP_PASSWORD: 'abcd efgh ijkl mnop' });
    expect(gmailOnly.gmail).toEqual({ user: 'eu@gmail.com', appPassword: 'abcdefghijklmnop', fromName: 'Browtique' });
    expect(gmailOnly.email).toBeNull();
    expect(loadConfig({}).gmail).toBeNull();
    const both = loadConfig({ GMAIL_USER: 'eu@gmail.com', GMAIL_APP_PASSWORD: 'x', RESEND_API_KEY: 're_1', EMAIL_FROM: 'B <a@b.com>' });
    expect(both.email).toEqual({ resendApiKey: 're_1', from: 'B <a@b.com>' });
  });
});
