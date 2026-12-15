export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Envia um e-mail; lança erro se o provedor recusar. */
export type Mailer = (msg: EmailMessage) => Promise<void>;

export interface EmailConfig {
  /** Chave da Resend (resend.com). */
  resendApiKey: string;
  /** Remetente, ex.: "Browtique <nao-responda@seudominio.com.br>" (domínio verificado na Resend). */
  from: string;
}

/** Envio pela API HTTP da Resend (sem biblioteca extra). */
export function createResendMailer(config: EmailConfig, fetchImpl: typeof fetch = fetch): Mailer {
  return async (msg) => {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: config.from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Resend recusou o e-mail (${res.status}): ${detail.slice(0, 300)}`);
    }
  };
}
