import { formatPhone, type Conversation, type WhatsAppConnection, type WhatsAppStatus } from '@browtique/shared';
import { Check, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage } from '../../api';
import { maskPhone } from '../../masks';
import { Modal } from '../Modal';
import { Alert, Button, Field } from '../ui';
import { useWhatsAppEvents } from './events';

export function NewConversationDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const c = await api<Conversation>('/whatsapp/conversations', { method: 'POST', body: { phone } });
      onClose();
      void navigate(`/whatsapp/${c.id}`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Nova conversa" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <Field
          label="Telefone"
          inputMode="tel"
          required
          placeholder="(32) 99999-9999"
          value={phone}
          onChange={(e) => setPhone(maskPhone(e.target.value))}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Abrir conversa
        </Button>
      </form>
    </Modal>
  );
}

export function SimulatorDialog({ onClose }: { onClose: () => void }) {
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/whatsapp/simulator/incoming', { method: 'POST', body: { phone, name: name || undefined, text } });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Simular mensagem recebida" onClose={onClose}>
      <form onSubmit={submit}>
        <Alert tone="info">Só para testar: a mensagem aparece como se uma cliente tivesse escrito.</Alert>
        {error && <Alert>{error}</Alert>}
        <Field label="Telefone" inputMode="tel" required value={phone} onChange={(e) => setPhone(maskPhone(e.target.value))} />
        <Field label="Nome no WhatsApp (opcional)" value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Mensagem" required value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Receber mensagem
        </Button>
      </form>
    </Modal>
  );
}

export const PROVIDER_LABEL: Record<WhatsAppStatus['provider'], string> = {
  simulador: 'Modo de teste',
  baileys: 'Conexão direta',
  evolution: 'Evolution API',
  meta: 'API oficial',
};

/** Conectar o celular pelo QR Code (só administradora). */
export function ConnectionDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<WhatsAppConnection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const load = useCallback(() => {
    api<WhatsAppConnection>('/whatsapp/connection').then(setInfo, (err) => setError(errorMessage(err)));
  }, []);
  useEffect(load, [load]);
  useWhatsAppEvents((e) => {
    if (e.type === 'connection' || e.type === 'resync') load();
  });

  async function run(path: 'start' | 'logout') {
    setBusy(true);
    setError(null);
    try {
      setInfo(await api<WhatsAppConnection>(`/whatsapp/connection/${path}`, { method: 'POST' }));
      setConfirmLogout(false);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Celular do WhatsApp" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      {!info && !error && <p className="py-8 text-center text-sm text-tinta/45">Carregando…</p>}

      {info?.state === 'desconectado' && (
        <div>
          <p className="mb-4 text-[15px] text-tinta/75">{info.detail}</p>
          <Alert tone="info">
            Conexão não oficial: use um chip de teste. O WhatsApp pode bloquear o número que usar este tipo de conexão.
          </Alert>
          <Button size="lg" className="w-full" disabled={busy} onClick={() => void run('start')}>
            Gerar QR Code
          </Button>
        </div>
      )}

      {info?.state === 'conectando' && (
        <p className="flex items-center justify-center gap-2 py-10 text-tinta/60">
          <Loader2 className="size-5 animate-spin text-bordo" /> {info.detail}
        </p>
      )}

      {info?.state === 'aguardando_qr' && info.qr && (
        <div className="text-center">
          <img src={info.qr} alt="QR Code para conectar o WhatsApp" className="mx-auto size-64 rounded-2xl bg-white p-2 ring-1 ring-linha" />
          <ol className="mx-auto mt-5 max-w-xs space-y-1.5 text-left text-sm text-tinta/70">
            <li>1. Abra o WhatsApp no celular do chip de teste</li>
            <li>2. Toque em ⋮ ou Configurações › Aparelhos conectados</li>
            <li>3. Toque em Conectar aparelho e aponte para este código</li>
          </ol>
          <p className="mt-4 text-xs text-tinta/45">O código muda sozinho a cada poucos segundos.</p>
        </div>
      )}

      {info?.state === 'conectado' && (
        <div>
          <div className="mb-5 flex items-center gap-3 rounded-2xl bg-fundo px-4 py-4">
            <span className="flex size-10 items-center justify-center rounded-full bg-bordo text-white">
              <Check className="size-5" strokeWidth={2.4} />
            </span>
            <span>
              <span className="block font-medium">Conectado</span>
              <span className="block text-sm text-tinta/55">{info.phone ? formatPhone(info.phone) : 'Número conectado'}</span>
            </span>
          </div>
          {confirmLogout ? (
            <div className="space-y-2">
              <p className="text-sm text-tinta/70">O sistema para de receber e enviar mensagens até conectar de novo.</p>
              <Button size="lg" className="w-full" disabled={busy} onClick={() => void run('logout')}>
                Sim, desconectar
              </Button>
              <Button variant="ghost" size="lg" className="w-full" onClick={() => setConfirmLogout(false)}>
                Cancelar
              </Button>
            </div>
          ) : (
            <Button variant="quiet" className="w-full" onClick={() => setConfirmLogout(true)}>
              Desconectar celular
            </Button>
          )}
        </div>
      )}
      {info?.history && info.history.length > 0 && (
        <details className="mt-5 rounded-2xl bg-fundo p-3 text-[13px]">
          <summary className="cursor-pointer font-medium text-tinta/70">Histórico da conexão</summary>
          <ul className="mt-2 space-y-1.5">
            {info.history.slice(0, 10).map((h) => (
              <li key={h.at + h.event} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-tinta/50">
                  {new Date(h.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="text-tinta/75">{h.event}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Modal>
  );
}

