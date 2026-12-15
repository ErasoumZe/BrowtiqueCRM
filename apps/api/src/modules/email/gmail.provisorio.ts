// PROVISÓRIO — envio pelo Gmail enquanto a Browtique não tem domínio próprio.
// Quando o domínio estiver verificado na Resend: configure RESEND_API_KEY/EMAIL_FROM,
// apague este arquivo, o ramo "gmail" em config.ts e app.ts, as variáveis GMAIL_*
// e a dependência nodemailer (passo a passo em COMO-DEPLOYAR.md › "E-mail").
import nodemailer from 'nodemailer';
import type { Mailer } from './mailer';

export interface GmailConfig {
  /** Conta do Gmail que envia (o remetente que aparece é este endereço). */
  user: string;
  /** Senha de app de 16 letras (myaccount.google.com › Senhas de app), não a senha do Gmail. */
  appPassword: string;
  /** Nome que aparece como remetente. */
  fromName: string;
}

export function createGmailMailer(config: GmailConfig): Mailer {
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: config.user, pass: config.appPassword },
  });
  return async (msg) => {
    await transport.sendMail({
      from: { name: config.fromName, address: config.user },
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
    });
  };
}
