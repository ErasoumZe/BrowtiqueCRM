import type { DeskSettings, TeamStats } from '@browtique/shared';
import { Clock, Headset, Inbox, Settings2, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { HBar } from '../components/dashboard/charts';
import { Alert, Button, Field, PageTitle, Segmented, Switch } from '../components/ui';
import { Card, TemplateField } from './AutomationsPage';

const minutes = (m: number | null) => (m === null ? '—' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);

/** Painel do atendimento (gestora): quem está atendendo, quanto e com que rapidez, e as regras da equipe. */
export function DeskPage() {
  const [days, setDays] = useState<'1' | '7' | '30'>('7');
  const [stats, setStats] = useState<TeamStats | null>(null);
  const [s, setS] = useState<DeskSettings | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api<TeamStats>(`/desk/stats?days=${days}`).then(setStats, (e) => setMsg({ tone: 'error', text: errorMessage(e) }));
  }, [days]);
  useEffect(() => {
    api<DeskSettings>('/desk/settings').then(setS, () => {});
  }, []);

  async function save(next: DeskSettings) {
    try {
      setS(await api<DeskSettings>('/desk/settings', { method: 'PUT', body: next }));
      setMsg({ tone: 'info', text: 'Salvo ✓' });
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  const maxMsgs = Math.max(1, ...(stats?.people.map((p) => p.messages) ?? []));
  return (
    <section className="max-w-3xl">
      <PageTitle
        subtitle="Quem está atendendo no WhatsApp, quanto e com que rapidez."
        actions={
          <Segmented
            label="Período"
            value={days}
            onChange={setDays}
            options={[
              { value: '1', label: 'Hoje' },
              { value: '7', label: '7 dias' },
              { value: '30', label: '30 dias' },
            ]}
          />
        }
      >
        Atendimento
      </PageTitle>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}

      {stats && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3">
            <div className="card p-4">
              <p className="flex items-center gap-1.5 text-[13px] text-tinta/55">
                <Inbox className="size-4 text-bordo" /> Esperando resposta agora
              </p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{stats.waitingNow}</p>
            </div>
            <div className="card p-4">
              <p className="flex items-center gap-1.5 text-[13px] text-tinta/55">
                <UserX className="size-4 text-bordo" /> Sem atendente
              </p>
              <p className="mt-1 text-3xl font-semibold tabular-nums">{stats.unassignedNow}</p>
            </div>
          </div>
          <Card icon={<Headset className="size-5" />} title="Por atendente" subtitle="Tempo de resposta: da mensagem da cliente até a primeira resposta da atendente.">
            <ul className="space-y-4">
              {stats.people.map((p) => (
                <li key={p.id}>
                  <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{p.name}</span>
                    <span className="text-tinta/60 tabular-nums">
                      {p.openNow} abertas · {p.conversations} conversas · {p.messages} mensagens ·{' '}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" /> {minutes(p.avgFirstResponseMin)}
                      </span>
                    </span>
                  </div>
                  <HBar value={p.messages} max={maxMsgs} />
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}

      {s && (
        <Card icon={<Settings2 className="size-5" />} title="Regras da equipe" subtitle="Valem para todas as atendentes.">
          <label className="mb-4 flex items-center justify-between gap-3 text-sm">
            <span>
              Assinatura automática
              <span className="block text-xs text-tinta/50">Põe o nome de quem respondeu em cima da mensagem (*Julya:*)</span>
            </span>
            <Switch checked={s.signature} label="Assinatura automática" onChange={() => void save({ ...s, signature: !s.signature })} />
          </label>
          <label className="mb-3 flex items-center justify-between gap-3 text-sm">
            <span>Mensagem ao encerrar o atendimento</span>
            <Switch
              checked={s.closing.enabled}
              label="Mensagem ao encerrar"
              onChange={() => void save({ ...s, closing: { ...s.closing, enabled: !s.closing.enabled } })}
            />
          </label>
          <TemplateField
            label="Texto de encerramento"
            value={s.closing.text}
            onChange={(text) => setS({ ...s, closing: { ...s.closing, text } })}
            variables={['#primeiroNome', '#nome']}
            rows={3}
          />
          <Field
            label="Encerrar sozinho conversas paradas há (horas, 0 = nunca)"
            type="number"
            min={0}
            value={s.autoCloseHours}
            onChange={(e) => setS({ ...s, autoCloseHours: Number(e.target.value) })}
            hint="Só encerra conversas sem mensagem por ler. Não manda mensagem para a cliente."
          />
          <Button variant="ghost" onClick={() => void save(s)}>
            Salvar regras
          </Button>
        </Card>
      )}
    </section>
  );
}
