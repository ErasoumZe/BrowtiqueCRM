import type { EmailMessage } from './mailer';

const esc = (s: string) =>
  s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]!);

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

interface LinkEmail {
  appUrl: string;
  to: string;
  name: string;
  subject: string;
  /** Pequena etiqueta acima do título. */
  kicker: string;
  intro: string;
  button: string;
  url: string;
  /** Validade do link, já em texto: "72 horas". */
  validity: string;
  footnote: string;
}

/** E-mail com a identidade Browtique: creme, bordô, logo e um botão. */
export function brandedLinkEmail(e: LinkEmail): EmailMessage {
  const font = "'Poppins','Helvetica Neue',Arial,sans-serif";
  const logo = `${e.appUrl}/email-logo.png`;
  const name = esc(firstName(e.name));
  const url = esc(e.url);
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(e.subject)}</title></head>
<body style="margin:0;padding:0;background:#faf7f2;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf7f2;padding:36px 12px;font-family:${font};">
    <tr><td align="center">
      <table role="presentation" width="480" cellpadding="0" cellspacing="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:22px;overflow:hidden;border:1px solid #ebe3d8;box-shadow:0 6px 28px rgba(89,7,37,0.07);">
        <tr><td style="height:6px;background:#590725;background-image:linear-gradient(90deg,#590725,#bb6572);font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td align="center" style="padding:36px 32px 6px;">
          <img src="${logo}" width="200" height="43" alt="BROWTIQUE" style="display:block;width:200px;height:auto;border:0;" />
          <div style="margin-top:14px;font-size:11px;letter-spacing:2px;color:#bb6572;font-weight:600;">${esc(e.kicker.toUpperCase())}</div>
        </td></tr>
        <tr><td style="padding:10px 36px 0;">
          <h1 style="margin:16px 0 8px;font-size:22px;color:#1f1a1c;font-weight:600;">Olá, ${name}!</h1>
          <p style="margin:0;font-size:15px;line-height:1.65;color:#5f5257;">${e.intro}</p>
        </td></tr>
        <tr><td align="center" style="padding:28px 36px 22px;">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#590725" style="border-radius:999px;">
            <a href="${url}" target="_blank" style="display:inline-block;padding:15px 34px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px;font-family:${font};">${esc(e.button)}</a>
          </td></tr></table>
        </td></tr>
        <tr><td style="padding:0 36px;">
          <div style="background:#f6eee1;border-radius:14px;padding:14px 18px;font-size:13px;line-height:1.6;color:#5f5257;">
            O link vale por <strong style="color:#590725;">${esc(e.validity)}</strong>. Se o botão não abrir, copie e cole no navegador:<br>
            <a href="${url}" style="color:#590725;word-break:break-all;">${url}</a>
          </div>
        </td></tr>
        <tr><td style="padding:24px 36px 32px;">
          <hr style="border:none;border-top:1px solid #ebe3d8;margin:0 0 16px;" />
          <p style="margin:0;font-size:12px;line-height:1.6;color:#a0959a;">${esc(e.footnote)}</p>
          <p style="margin:10px 0 0;font-size:12px;color:#a0959a;">Com carinho, equipe <strong style="color:#590725;">Browtique</strong> 💕</p>
        </td></tr>
      </table>
      <div style="margin-top:16px;font-size:11px;color:#b5a9ad;font-family:${font};">Browtique · Rua Halfeld, 525 – loja 116 · Juiz de Fora</div>
    </td></tr>
  </table>
</body></html>`;
  const text = `Olá, ${firstName(e.name)}!

${e.intro.replace(/<[^>]+>/g, '')}

${e.button}: ${e.url}

O link vale por ${e.validity}.
${e.footnote}

Equipe Browtique`;
  return { to: e.to, subject: e.subject, html, text };
}

export function inviteEmail(p: { appUrl: string; to: string; name: string; url: string; hours: number }) {
  return brandedLinkEmail({
    ...p,
    subject: 'Seu acesso ao sistema da Browtique',
    kicker: 'Convite',
    intro:
      'Você foi convidada para usar o sistema do studio <strong style="color:#590725;">Browtique</strong>: agenda, clientes, WhatsApp e muito mais. Toque no botão para criar a sua senha.',
    button: 'Criar minha senha',
    validity: `${p.hours} horas`,
    footnote: 'Se você não esperava este convite, pode ignorar este e-mail com segurança.',
  });
}

export function resetEmail(p: { appUrl: string; to: string; name: string; url: string; hours: number }) {
  return brandedLinkEmail({
    ...p,
    subject: 'Criar uma nova senha — Browtique',
    kicker: 'Nova senha',
    intro: 'Recebemos um pedido para criar uma nova senha para o seu acesso. Toque no botão para escolher a nova senha.',
    button: 'Criar nova senha',
    validity: p.hours === 1 ? '1 hora' : `${p.hours} horas`,
    footnote: 'Se não foi você que pediu, pode ignorar este e-mail: a sua senha continua a mesma.',
  });
}
