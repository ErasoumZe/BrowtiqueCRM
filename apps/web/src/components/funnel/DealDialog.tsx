import {
  formatCents,
  formatPhone,
  timeInStage,
  type Deal,
  type DealHistoryItem,
  type Funnel,
  type Service,
} from '@browtique/shared';
import { MessageCircle, Trash2, UserRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { useAuth } from '../../auth';
import { centsToMoney, moneyToCents } from '../../masks';
import { MoneyField } from '../finance/EntryDialogs';
import { Modal, Select } from '../Modal';
import { Alert, Button } from '../ui';
import { STAGE_COLOR } from './stageUi';

const REASON: Record<DealHistoryItem['reason'], string> = {
  manual: '',
  criado: 'criado',
  conversa: 'mensagem no WhatsApp',
  agenda: 'horário marcado',
  caixa: 'pagamento no caixa',
  automacao: 'follow-up automático',
};

const when = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );

/** Cartão aberto: etapa, valor do negócio, serviço de interesse, responsável, anotações e histórico. */
export function DealDialog({ deal, funnel, onClose, onSaved }: { deal: Deal; funnel: Funnel; onClose: () => void; onSaved: () => void }) {
  const { me } = useAuth();
  const [stageId, setStageId] = useState(deal.stageId);
  const [value, setValue] = useState(deal.valueCents !== null ? centsToMoney(deal.valueCents) : '');
  const [serviceId, setServiceId] = useState(deal.service?.id ?? '');
  const [assigned, setAssigned] = useState(deal.assignedTo?.id ?? '');
  const [notes, setNotes] = useState(deal.notes);
  const [services, setServices] = useState<Service[]>([]);
  const [team, setTeam] = useState<{ id: string; name: string }[]>([]);
  const [history, setHistory] = useState<DealHistoryItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Service[]>('/services').then((s) => setServices(s.filter((x) => x.active !== false)), () => {});
    api<{ id: string; name: string }[]>('/funnels/team').then(setTeam, () => {});
    api<DealHistoryItem[]>(`/deals/${deal.id}/history`).then(setHistory, () => {});
  }, [deal.id]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (stageId !== deal.stageId) await api(`/deals/${deal.id}/move`, { method: 'POST', body: { stageId } });
      await api(`/deals/${deal.id}`, {
        method: 'PATCH',
        body: {
          valueCents: value ? moneyToCents(value) : null,
          serviceId: serviceId || null,
          assignedUserId: assigned || null,
          notes,
        },
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Tirar ${deal.name} deste funil? O histórico do cartão é apagado.`)) return;
    try {
      await api(`/deals/${deal.id}`, { method: 'DELETE' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const stage = funnel.stages.find((s) => s.id === deal.stageId);

  return (
    <Modal title={deal.name} onClose={onClose}>
      <form onSubmit={save}>
        <p className="-mt-3 mb-4 flex flex-wrap items-center gap-2 text-sm text-tinta/55">
          {formatPhone(deal.phone)}
          {stage && (
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STAGE_COLOR[stage.color].soft}`}>
              {stage.name} há {timeInStage(deal.stageEnteredAt)}
            </span>
          )}
        </p>
        <div className="mb-5 flex flex-wrap gap-2">
          {deal.conversationId && me?.screens.includes('whatsapp') && (
            <Link to={`/whatsapp/${deal.conversationId}`} className="inline-flex items-center gap-2 rounded-full bg-[#25d366]/12 px-3.5 py-2 text-sm font-medium text-[#128c4a]">
              <MessageCircle className="size-4" /> Abrir conversa
            </Link>
          )}
          {deal.client && me?.screens.includes('clientes') && (
            <Link to={`/clientes/${deal.client.id}`} className="inline-flex items-center gap-2 rounded-full bg-tinta/[0.06] px-3.5 py-2 text-sm font-medium">
              <UserRound className="size-4" /> Ficha da cliente
            </Link>
          )}
        </div>

        {error && <Alert>{error}</Alert>}
        <Select label="Etapa" value={stageId} onChange={(e) => setStageId(e.target.value)}>
          {funnel.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <MoneyField label="Valor do negócio" value={value} onChange={setValue} />
          <Select label="Serviço de interesse" value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">Não definido</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} · {formatCents(s.priceCents)}
              </option>
            ))}
          </Select>
        </div>
        <Select label="Responsável" value={assigned} onChange={(e) => setAssigned(e.target.value)}>
          <option value="">Ninguém</option>
          {team.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </Select>
        <label htmlFor="deal-notes" className="mb-1.5 block text-[13px] font-medium text-tinta/70">
          Anotações
        </label>
        <textarea
          id="deal-notes"
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Ex.: quer micro em janeiro, prefere sábado de manhã"
          className="mb-5 w-full resize-y rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Salvar
        </Button>
        <Button type="button" variant="quiet" className="mt-2 w-full" onClick={() => void remove()}>
          <Trash2 className="size-4" /> Tirar do funil
        </Button>
      </form>

      {history.length > 0 && (
        <section className="mt-6 border-t border-linha pt-4">
          <h3 className="mb-2 text-sm font-semibold text-tinta/60">Histórico</h3>
          <ol className="space-y-1.5 text-sm">
            {history.map((h, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-24 shrink-0 text-tinta/45 tabular-nums">{when(h.at)}</span>
                <span className="text-tinta/75">
                  {h.fromStage ? `${h.fromStage} → ` : ''}
                  <strong className="font-medium">{h.toStage}</strong>
                  {h.reason !== 'manual' && <span className="text-tinta/45"> · {REASON[h.reason]}</span>}
                  {h.by && <span className="text-tinta/45"> · {h.by.split(' ')[0]}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </Modal>
  );
}
