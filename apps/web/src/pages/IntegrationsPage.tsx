import {
  INTEGRATION_EVENT_LABELS,
  INTEGRATION_EVENTS,
  type ApiKey,
  type IntegrationEvent,
  type MetaPixelSettings,
  type Webhook,
} from '@browtique/shared';
import { DatabaseBackup, Download, KeyRound, Plug, Send, Trash2, Webhook as WebhookIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Alert, Button, Field, PageTitle, Switch } from '../components/ui';
import { Card } from './AutomationsPage';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');
const link = 'inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-tinta/[0.06] px-4 text-sm font-medium transition hover:bg-tinta/[0.1]';

/** Integrações: baixar dados, webhooks, API própria e Meta Pixel. Só a admin. */
export function IntegrationsPage() {
  const [hooks, setHooks] = useState<Webhook[]>([]);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [pixel, setPixel] = useState<MetaPixelSettings | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [hookUrl, setHookUrl] = useState('');
  const [hookEvents, setHookEvents] = useState<IntegrationEvent[]>(['horario_marcado']);
  const [keyName, setKeyName] = useState('');

  const load = () => {
    api<Webhook[]>('/integrations/webhooks').then(setHooks, () => {});
    api<ApiKey[]>('/integrations/api-keys').then(setKeys, () => {});
    api<MetaPixelSettings>('/integrations/meta-pixel').then(setPixel, () => {});
  };
  useEffect(load, []);

  async function run<T>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> {
    setMsg(null);
    try {
      const r = await fn();
      if (ok) setMsg({ tone: 'info', text: ok });
      load();
      return r;
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
      return undefined;
    }
  }

  return (
    <section className="max-w-3xl">
      <PageTitle subtitle="Levar os dados do studio para outros lugares: planilhas, Google Contatos, outros sistemas e anúncios.">Integrações</PageTitle>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      <Card icon={<DatabaseBackup className="size-5" />} title="Baixar dados" subtitle="Cópia de segurança e listas para usar em outros programas.">
        <div className="flex flex-wrap gap-2">
          <a href="/api/export/backup.json" download className={link}>
            <Download className="size-4" /> Backup completo
          </a>
          <a href="/api/export/contacts.vcf" download className={link}>
            <Download className="size-4" /> Contatos (Google/celular)
          </a>
          <a href="/api/export/clients.csv" download className={link}>
            <Download className="size-4" /> Clientes (planilha)
          </a>
        </div>
        <p className="mt-3 text-xs text-tinta/50">
          Google Contatos: em contacts.google.com, “Importar” e escolha o arquivo .vcf. O backup tem tudo do banco, menos senhas; fotos ficam no armazenamento.
        </p>
      </Card>

      <Card icon={<WebhookIcon className="size-5" />} title="Webhooks" subtitle="Avisa outro sistema (Zapier, Make, n8n, planilha…) quando algo acontece aqui.">
        <ul className="mb-4 space-y-2">
          {hooks.map((h) => (
            <li key={h.id} className="rounded-2xl bg-fundo p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium">{h.url}</span>
                <Switch
                  checked={h.active}
                  label={`Webhook ${h.url} ligado`}
                  onChange={() => void run(() => api(`/integrations/webhooks/${h.id}`, { method: 'PUT', body: { url: h.url, events: h.events, active: !h.active } }))}
                />
                <button type="button" aria-label="Enviar teste" title="Enviar teste" onClick={() => void run(() => api(`/integrations/webhooks/${h.id}/test`, { method: 'POST' }), 'Teste enviado.')} className="rounded-lg p-1.5 text-tinta/55 hover:bg-white">
                  <Send className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Excluir webhook"
                  onClick={() => window.confirm('Excluir este webhook?') && void run(() => api(`/integrations/webhooks/${h.id}`, { method: 'DELETE' }))}
                  className="rounded-lg p-1.5 text-tinta/55 hover:bg-white hover:text-rose-700"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <p className="mt-1 text-xs text-tinta/55">{h.events.map((e) => INTEGRATION_EVENT_LABELS[e]).join(' · ')}</p>
              <p className="mt-1 text-xs text-tinta/45">
                Último envio: {when(h.lastSentAt)} {h.lastStatus ? `(${h.lastStatus})` : ''} {h.lastError ? `· ${h.lastError}` : ''}
              </p>
              <details className="mt-1 text-xs text-tinta/50">
                <summary className="cursor-pointer">Segredo da assinatura</summary>
                <code className="break-all">{h.secret}</code> — confira o cabeçalho X-Browtique-Signature (HMAC-SHA256 do corpo).
              </details>
            </li>
          ))}
        </ul>
        <Field label="Endereço (https://)" placeholder="https://hooks.zapier.com/…" value={hookUrl} onChange={(e) => setHookUrl(e.target.value)} />
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Eventos">
          {INTEGRATION_EVENTS.map((ev) => (
            <button
              key={ev}
              type="button"
              aria-pressed={hookEvents.includes(ev)}
              onClick={() => setHookEvents((list) => (list.includes(ev) ? list.filter((x) => x !== ev) : [...list, ev]))}
              className={`rounded-full px-3 py-1 text-[13px] ${hookEvents.includes(ev) ? 'bg-bordo text-white' : 'bg-white ring-1 ring-linha'}`}
            >
              {INTEGRATION_EVENT_LABELS[ev]}
            </button>
          ))}
        </div>
        <Button
          variant="ghost"
          disabled={!hookUrl || hookEvents.length === 0}
          onClick={() => void run(() => api('/integrations/webhooks', { method: 'POST', body: { url: hookUrl, events: hookEvents } }), 'Webhook criado.').then(() => setHookUrl(''))}
        >
          <Plug className="size-4" /> Adicionar webhook
        </Button>
      </Card>

      <Card icon={<KeyRound className="size-5" />} title="API própria" subtitle="Para outro sistema ler clientes e horários com segurança (só leitura).">
        {newKey && (
          <Alert tone="info">
            Copie a chave agora (ela não aparece de novo): <code className="break-all font-semibold">{newKey}</code>
          </Alert>
        )}
        <ul className="mb-4 space-y-1.5 text-sm">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-2 rounded-xl bg-fundo px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{k.name}</span> <span className="text-tinta/50">{k.prefix}</span>
                <span className="block text-xs text-tinta/45">Último uso: {when(k.lastUsedAt)}</span>
              </span>
              {k.revoked ? (
                <span className="text-xs text-tinta/45">revogada</span>
              ) : (
                <Button variant="quiet" onClick={() => window.confirm(`Revogar a chave "${k.name}"?`) && void run(() => api(`/integrations/api-keys/${k.id}`, { method: 'DELETE' }))}>
                  Revogar
                </Button>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-end gap-2 [&>div]:mb-0 [&>div]:flex-1">
          <Field label="Nome da chave" placeholder="ex.: Planilha do financeiro" value={keyName} onChange={(e) => setKeyName(e.target.value)} />
          <Button
            variant="ghost"
            disabled={keyName.trim().length < 2}
            onClick={() =>
              void run(() => api<{ key: string }>('/integrations/api-keys', { method: 'POST', body: { name: keyName } })).then((r) => {
                if (r) setNewKey(r.key);
                setKeyName('');
              })
            }
          >
            Criar chave
          </Button>
        </div>
        <p className="mt-3 text-xs text-tinta/50">
          Uso: <code>GET /api/v1/clients</code> e <code>GET /api/v1/appointments?from=AAAA-MM-DD&amp;to=AAAA-MM-DD</code>, com o cabeçalho{' '}
          <code>Authorization: Bearer btq_…</code>.
        </p>
      </Card>

      {pixel && (
        <Card
          icon={<Plug className="size-5" />}
          title="Meta Pixel (API de Conversões)"
          subtitle="Conta para os anúncios do Instagram/Facebook quem virou cliente, marcou e pagou. O telefone vai em código (hash), nunca o número."
          action={<Switch checked={pixel.enabled} label="Meta Pixel ligado" onChange={() => void run(() => api('/integrations/meta-pixel', { method: 'PUT', body: { ...pixel, enabled: !pixel.enabled } }))} />}
        >
          <div className="grid gap-x-3 sm:grid-cols-2">
            <Field label="ID do Pixel" value={pixel.pixelId} onChange={(e) => setPixel({ ...pixel, pixelId: e.target.value })} />
            <Field label="Código de teste (opcional)" value={pixel.testEventCode} onChange={(e) => setPixel({ ...pixel, testEventCode: e.target.value })} />
          </div>
          <Field label="Token de acesso (Gerenciador de Eventos)" type="password" value={pixel.accessToken} onChange={(e) => setPixel({ ...pixel, accessToken: e.target.value })} />
          <Button variant="ghost" onClick={() => void run(() => api('/integrations/meta-pixel', { method: 'PUT', body: pixel }), 'Salvo.')}>
            Salvar
          </Button>
          <p className="mt-3 text-xs text-tinta/50">Eventos: cliente cadastrada (Lead), horário marcado (Schedule), pagamento recebido (Purchase, com valor).</p>
        </Card>
      )}
    </section>
  );
}
