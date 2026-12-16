import {
  APPOINTMENT_STATUSES,
  formatCents,
  formatPhone,
  type PaymentMethod,
  fromMinutes,
  STATUS_LABELS,
  toMinutes,
  weekdayOf,
  type Appointment,
  type Client,
  type AppointmentMessages,
  type AppointmentStatus, isReferralSource } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../../api';
import { brDateToIso } from '../../masks';
import type { Catalog } from '../../catalog';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field, Initials } from '../ui';
import { CalendarClock, Check, ChevronRight, FileText, MessageCircle, MessageSquareText } from 'lucide-react';
import { useAuth } from '../../auth';
import { centsToMoney, moneyToCents } from '../../masks';
import { MethodPicker, MoneyField } from '../finance/EntryDialogs';
import { CardFields, cardBody, NO_CARD, useMachines, type CardChoice } from '../payments/CardFields';
import { ClientPicker, type ClientChoice } from './ClientPicker';
import { RepeatField } from './RepeatField';
import { ExtraServices, ProductsPicker, type ExtraService, type ProductLine } from './BookingExtras';
import { describeRecurrence, type BookedAppointment, type Recurrence } from '@browtique/shared';
import { Pencil, Repeat } from 'lucide-react';

/** Pagamento do atendimento: quanto foi pago e registro do restante (só para quem tem o Caixa). */
function PaymentSection({ appointment, onSaved }: { appointment: Appointment; onSaved: () => void }) {
  const remaining = Math.max(0, appointment.priceCents - appointment.paidCents);
  // Valor no cartão (ex.: R$ 50 no dinheiro, R$ 52 no cartão): vale quando ainda não pagou nada.
  const cardPrice = appointment.cardPriceCents && appointment.paidCents === 0 ? appointment.cardPriceCents : null;
  const [amount, setAmount] = useState(remaining > 0 ? centsToMoney(remaining) : '');
  const [method, setMethodState] = useState<PaymentMethod>('pix');
  const [card, setCard] = useState<CardChoice>(NO_CARD);
  const machines = useMachines();
  const setMethod = (next: PaymentMethod) => {
    const isCard = (m: PaymentMethod) => m === 'debito' || m === 'credito';
    if (cardPrice && isCard(next) !== isCard(method)) setAmount(centsToMoney(isCard(next) ? cardPrice : remaining));
    setMethodState(next);
  };
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const progress = appointment.priceCents > 0 ? Math.min(1, appointment.paidCents / appointment.priceCents) : 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/finance/payments', {
        method: 'POST',
        body: { appointmentId: appointment.id, amountCents: moneyToCents(amount), method, date: appointment.date, ...cardBody(method, card) },
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 rounded-2xl bg-fundo p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-tinta/80">Pagamento</p>
          <p className="text-sm text-tinta/55">
            {remaining === 0 && appointment.paidCents > 0 ? (
              <span className="inline-flex items-center gap-1 text-bordo">
                <Check className="size-4" strokeWidth={2.4} /> Pago {formatCents(appointment.paidCents)}
              </span>
            ) : (
              <>
                {formatCents(appointment.paidCents)} de {formatCents(appointment.priceCents)}
              </>
            )}
          </p>
        </div>
        {!open && remaining > 0 && (
          <Button variant="ghost" onClick={() => setOpen(true)}>
            Registrar pagamento
          </Button>
        )}
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-tinta/[0.06]">
        <div className="h-full rounded-full bg-rosa transition-all duration-500 ease-apple" style={{ width: `${progress * 100}%` }} />
      </div>
      {open && (
        <form onSubmit={submit} className="mt-4">
          {error && <Alert>{error}</Alert>}
          <MoneyField label="Valor recebido" value={amount} onChange={setAmount} />
          <MethodPicker value={method} onChange={setMethod} />
          {cardPrice && (
            <p className="-mt-2 mb-4 text-xs text-tinta/50">
              {formatCents(appointment.priceCents)} no dinheiro/Pix · {formatCents(cardPrice)} no cartão
            </p>
          )}
          <CardFields method={method} amountCents={moneyToCents(amount)} value={card} onChange={setCard} machines={machines} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              Confirmar recebimento
            </Button>
            <Button type="button" variant="quiet" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

export interface NewPreset {
  date: string;
  time: string;
  professionalId?: string;
  /** Fim escolhido arrastando na agenda ("HH:MM"). */
  endTime?: string;
}

export interface Slot {
  professionalId: string;
  serviceId: string;
  date: string;
  time: string;
  /** Duração escolhida na hora de marcar (começa com a do serviço). */
  durationMin: number | null;
  /** A duração foi escolhida à mão (arrastando ou no "Termina às"): trocar o serviço não muda. */
  customDuration?: boolean;
}

/** Fim do horário ("HH:MM") a partir do início e da duração. */
export function slotEnd(slot: Slot, catalog: Catalog): string | null {
  const minutes = slot.durationMin ?? catalog.services.find((s) => s.id === slot.serviceId)?.durationMin;
  if (!slot.time || !minutes) return null;
  return fromMinutes(toMinutes(slot.time) + minutes);
}

function SlotFields({
  catalog,
  professionalId,
  serviceId,
  date,
  time,
  durationMin,
  customDuration,
  set,
}: Slot & {
  catalog: Catalog;
  set: (patch: Partial<Slot>) => void;
}) {
  const professional = catalog.professionals.find((p) => p.id === professionalId);
  const services = catalog.services.filter(
    (s) => (s.active && professional?.serviceIds.includes(s.id)) || s.id === serviceId,
  );
  const service = catalog.services.find((s) => s.id === serviceId);
  const minutes = durationMin ?? service?.durationMin ?? null;
  const endTime = time && minutes ? fromMinutes(toMinutes(time) + minutes) : null;
  // Aviso (não bloqueia): marcar fora do expediente da profissional é permitido das 07:00 às 20:00.
  const shift = professional && date ? catalog.hours.professionals[professional.id]?.find((h) => h.weekday === weekdayOf(date)) : undefined;
  const outsideShift =
    shift && time && endTime && (toMinutes(time) < toMinutes(shift.start) || toMinutes(endTime) > toMinutes(shift.end)) ? `${shift.start}–${shift.end}` : null;
  return (
    <>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Select
          label="Profissional"
          required
          value={professionalId}
          onChange={(e) => {
            const next = catalog.professionals.find((p) => p.id === e.target.value);
            set({
              professionalId: e.target.value,
              serviceId: next?.serviceIds.includes(serviceId) ? serviceId : '',
            });
          }}
        >
          <option value="">Escolha</option>
          {catalog.professionals
            .filter((p) => p.active || p.id === professionalId)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
        <Select
          label="Serviço"
          required
          value={serviceId}
          onChange={(e) =>
            set({
              serviceId: e.target.value,
              // Se a duração já foi escolhida (arrastando ou no "Termina às"), mantém.
              ...(customDuration ? {} : { durationMin: catalog.services.find((s) => s.id === e.target.value)?.durationMin ?? null }),
            })
          }
        >
          <option value="">{professionalId ? 'Escolha' : 'Escolha a profissional antes'}</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.durationMin} min)
            </option>
          ))}
        </Select>
        <Field label="Data" type="date" required value={date} onChange={(e) => set({ date: e.target.value })} />
        <Field label="Horário" type="time" step={300} required value={time} onChange={(e) => set({ time: e.target.value })} />
      </div>
      {time && (minutes ?? 0) > 0 && (
        <div className="-mt-1 mb-5 rounded-2xl bg-fundo p-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="termina" className="text-sm text-tinta/70">
              Termina às
            </label>
            <input
              id="termina"
              type="time"
              step={300}
              value={endTime ?? ''}
              onChange={(e) => {
                const next = toMinutes(e.target.value) - toMinutes(time);
                if (e.target.value && next > 0) set({ durationMin: next, customDuration: true });
              }}
              className="h-9 rounded-xl border border-linha bg-white px-2.5 text-[15px] tabular-nums outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
            />
            <span className="text-sm text-tinta/50">({minutes} min)</span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="Duração">
            {[...new Set([service?.durationMin, 30, 40, 60, 90, 120].filter((m): m is number => Boolean(m)))]
              .sort((a, b) => a - b)
              .map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={minutes === m}
                  onClick={() => set({ durationMin: m, customDuration: m !== service?.durationMin })}
                  className={`rounded-full px-3 py-1 text-[13px] font-medium transition ${
                    minutes === m ? 'bg-bordo text-white' : 'bg-white text-tinta/70 ring-1 ring-linha hover:ring-rosa'
                  }`}
                >
                  {m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)}h${m % 60}` : `${m / 60}h`}
                  {m === service?.durationMin ? ' · padrão' : ''}
                </button>
              ))}
          </div>
          {outsideShift && (
            <p className="mt-2 text-[13px] text-amber-900">
              Fora do expediente da {professional!.name.split(' ')[0]} ({outsideShift}): ela vai precisar chegar mais cedo ou sair mais tarde.
            </p>
          )}
        </div>
      )}
    </>
  );
}

export function NewAppointmentDialog({
  catalog,
  preset,
  onClose,
  onSaved,
}: {
  catalog: Catalog;
  preset: NewPreset;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [client, setClient] = useState<ClientChoice | null>(null);
  const [slot, setSlot] = useState<Slot>({
    professionalId: preset.professionalId ?? '',
    serviceId: '',
    date: preset.date,
    time: preset.time,
    durationMin: preset.endTime ? toMinutes(preset.endTime) - toMinutes(preset.time) : null,
    customDuration: Boolean(preset.endTime),
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [repeat, setRepeat] = useState<Recurrence | null>(null);
  const [custom, setCustom] = useState(false);
  // Resumo da série depois de marcar, quando alguma data não coube.
  const [summary, setSummary] = useState<BookedAppointment['series'] | null>(null);
  const [extras, setExtras] = useState<ExtraService[]>([]);
  const [products, setProducts] = useState<ProductLine[]>([]);
  const [notes, setNotes] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!client) {
      setError('Escolha a cliente.');
      return;
    }
    if (extras.some((x) => !x.serviceId)) return setError('Escolha o serviço de cada linha (ou tire a linha vazia).');
    if (products.some((x) => !x.productId)) return setError('Escolha o produto de cada linha (ou tire a linha vazia).');
    setBusy(true);
    setError(null);
    try {
      const booked = await api<BookedAppointment>('/appointments', {
        method: 'POST',
        body: {
          ...(repeat ? { repeat } : {}),
          professionalId: slot.professionalId,
          serviceId: slot.serviceId,
          date: slot.date,
          time: slot.time,
          ...(slotEnd(slot, catalog) ? { endTime: slotEnd(slot, catalog) } : {}),
          ...(extras.length ? { extraServices: extras.map((x) => ({ serviceId: x.serviceId, ...(x.durationMin ? { durationMin: x.durationMin } : {}) })) } : {}),
          ...(products.length ? { products } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(client.kind === 'existing'
            ? { clientId: client.client.id }
            : {
                newClient: {
                  name: client.name,
                  phone: client.phone,
                  birthDate: brDateToIso(client.birthDate),
                  leadSource: client.leadSource || null,
                  colorId: client.colorId,
                  referredById: isReferralSource(client.leadSource) ? (client.referredBy?.id ?? null) : null,
                },
              }),
        },
      });
      if (booked.series?.skipped.length) setSummary(booked.series);
      else onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const br = (d: string) => d.split('-').reverse().join('/');
  if (summary)
    return (
      <Modal title="Horários marcados" onClose={onSaved}>
        <p className="mb-3">
          {summary.created} {summary.created === 1 ? 'horário marcado' : 'horários marcados'} ({describeRecurrence(repeat)}).
        </p>
        <Alert>
          {summary.skipped.length === 1 ? 'Esta data ficou de fora' : 'Estas datas ficaram de fora'} por não caber na agenda:
          <ul className="mt-1 list-disc pl-5">
            {summary.skipped.map((s) => (
              <li key={s.date}>
                {br(s.date)} — {s.reason}
              </li>
            ))}
          </ul>
        </Alert>
        <Button className="w-full" onClick={onSaved}>
          Ok
        </Button>
      </Modal>
    );

  return (
    <Modal title="Novo horário" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <ClientPicker
          value={client}
          onChange={(next) => {
            setClient(next);
            setError(null);
          }}
        />
        <SlotFields catalog={catalog} {...slot} set={(p) => setSlot({ ...slot, ...p })} />
        <ExtraServices catalog={catalog} professionalId={slot.professionalId} startsAt={slotEnd(slot, catalog)} value={extras} onChange={setExtras} />
        <ProductsPicker value={products} onChange={setProducts} />
        <label className="mb-4 block">
          <span className="mb-1.5 block text-sm font-medium text-tinta/80">Observação (opcional)</span>
          <textarea
            rows={2}
            maxLength={1000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Algo importante para quem vai atender: alergia, preferência, primeira vez…"
            className="w-full resize-none rounded-xl border border-linha bg-white px-3 py-2 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
          />
        </label>
        <RepeatField value={repeat} onChange={setRepeat} date={slot.date} custom={custom} onCustom={setCustom} />
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Marcando…' : repeat ? 'Marcar horários' : 'Marcar horário'}
        </Button>
      </form>
    </Modal>
  );
}

export function EditAppointmentDialog({
  catalog,
  appointment,
  visit = [],
  onClose,
  onSaved,
}: {
  catalog: Catalog;
  appointment: Appointment;
  /** Todos os serviços da visita (bloco único na agenda), quando há mais de um. */
  visit?: Appointment[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { me } = useAuth();
  const [slot, setSlot] = useState<Slot>({
    professionalId: appointment.professional.id,
    serviceId: appointment.service.id,
    date: appointment.date,
    time: appointment.start,
    durationMin: toMinutes(appointment.end) - toMinutes(appointment.start),
    customDuration: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [, bump] = useState(0);
  // "Editar atendimento": cliente, profissional, serviço, dia, horário e duração, tudo de uma vez.
  const [editing, setEditing] = useState(false);
  const [client, setClient] = useState<ClientChoice | null>(null);
  async function startEditing() {
    setError(null);
    try {
      const c = await api<Client>(`/clients/${appointment.client.id}`);
      setClient({ kind: 'existing', client: c });
    } catch {
      setClient({ kind: 'existing', client: { ...appointment.client, color: null, leadSource: null } });
    }
    setEditing(true);
  }

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await api(`/appointments/${appointment.id}`, { method: 'PATCH', body });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function reschedule(e: FormEvent) {
    e.preventDefault();
    if (!client) return setError('Escolha a cliente.');
    const changes: Record<string, string> = {};
    // Cliente nova cadastrada na hora: cria o cadastro antes de trocar.
    let clientId = client.kind === 'existing' ? client.client.id : null;
    if (client.kind === 'new') {
      try {
        const created = await api<Client>('/clients', {
          method: 'POST',
          body: {
            name: client.name, phone: client.phone, birthDate: brDateToIso(client.birthDate), leadSource: client.leadSource || null, colorId: client.colorId,
            referredById: isReferralSource(client.leadSource) ? (client.referredBy?.id ?? null) : null,
          },
        });
        clientId = created.id;
      } catch (err) {
        return setError(errorMessage(err));
      }
    }
    if (clientId && clientId !== appointment.client.id) changes.clientId = clientId;
    if (slot.professionalId !== appointment.professional.id) changes.professionalId = slot.professionalId;
    if (slot.serviceId !== appointment.service.id) changes.serviceId = slot.serviceId;
    if (slot.date !== appointment.date) changes.date = slot.date;
    if (slot.time !== appointment.start) changes.time = slot.time;
    const end = slotEnd(slot, catalog);
    if (end && (Object.keys(changes).length > 0 || end !== appointment.end)) changes.endTime = end;
    if (Object.keys(changes).length === 0) return onClose();
    void send(changes);
  }

  const setStatus = (status: AppointmentStatus) => void send({ status });
  async function cancelSeries() {
    if (!window.confirm('Cancelar este horário e os próximos desta repetição?')) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/appointments/${appointment.id}/cancel-series`, { method: 'POST' });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const canReceive = me?.screens.includes('financeiro') ?? false;
  const parts = [...visit].sort((x, y) => x.start.localeCompare(y.start));

  return (
    <Modal
      title={
        parts.length > 1
          ? `${parts[0]!.start}–${parts[parts.length - 1]!.end} · ${parts.map((p) => p.service.name).join(' + ')}`
          : `${appointment.start}–${appointment.end} · ${appointment.service.name}`
      }
      onClose={onClose}
    >
      {error && <Alert>{error}</Alert>}
      {parts.length > 1 && (
        <p className="mb-4 rounded-2xl bg-fundo px-4 py-3 text-sm text-tinta/70">
          Visita com {parts.length} serviços:{' '}
          {parts.map((p) => `${p.service.name} (${p.start}–${p.end})`).join(', ')}. Remarcar, confirmar ou cancelar vale para todos.
        </p>
      )}
      <Link
        to={`/clientes/${appointment.client.id}`}
        className="group mb-6 flex items-center gap-3 rounded-2xl bg-fundo p-3 transition hover:bg-offwhite"
      >
        <Initials name={appointment.client.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{appointment.client.name}</span>
          <span className="block truncate text-sm text-tinta/50">
            {formatPhone(appointment.client.phone)} · com {appointment.professional.name}
          </span>
        </span>
        <ChevronRight className="size-[18px] text-tinta/25 group-hover:text-bordo" />
      </Link>

      {editing ? (
        <form onSubmit={(e) => void reschedule(e)} className="mb-6 rounded-2xl p-4 ring-1 ring-linha">
          <p className="mb-3 font-semibold">Editar atendimento</p>
          <ClientPicker value={client} onChange={setClient} />
          <SlotFields catalog={catalog} {...slot} set={(p) => setSlot({ ...slot, ...p })} />
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="flex-1">
              {busy ? 'Salvando…' : 'Salvar alterações'}
            </Button>
            <Button type="button" variant="quiet" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </div>
        </form>
      ) : (
        <Button variant="ghost" className="mb-6 w-full" onClick={() => void startEditing()}>
          <Pencil className="size-4" /> Editar atendimento
        </Button>
      )}

      <p className="mb-2 text-sm font-medium text-tinta/80">Situação</p>
      <div className="mb-6 flex flex-wrap gap-2">
        {APPOINTMENT_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            disabled={busy}
            aria-pressed={appointment.status === s}
            onClick={() => setStatus(s)}
            className={`rounded-full px-3 py-1.5 text-sm ring-1 transition-colors disabled:opacity-50 ${
              appointment.status === s
                ? 'bg-bordo text-offwhite ring-bordo'
                : 'bg-white ring-linha hover:ring-rosa'
            }`}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      {appointment.seriesId && (
        <p className="-mt-4 mb-6 flex flex-wrap items-center gap-x-2 text-sm text-tinta/55">
          <Repeat className="size-3.5" /> Este horário se repete.
          {['agendado', 'confirmado'].includes(appointment.status) && (
            <button type="button" disabled={busy} onClick={() => void cancelSeries()} className="font-medium text-bordo hover:underline disabled:opacity-50">
              Cancelar este e os próximos
            </button>
          )}
        </p>
      )}

      <PriceField
        appointment={appointment}
        onChanged={(updated) => {
          Object.assign(appointment, updated);
          bump((n) => n + 1);
        }}
      />

      <NotesField appointment={appointment} />

      <AppointmentProducts
        appointment={appointment}
        onChanged={(updated) => {
          Object.assign(appointment, updated);
          bump((n) => n + 1);
        }}
      />

      {me?.screens.includes('whatsapp') && <WhatsAppActions appointmentId={appointment.id} canAskConfirmation={appointment.status === 'agendado'} />}

      {canReceive && appointment.status !== 'cancelado' && (
        <PaymentSection key={appointment.priceCents} appointment={appointment} onSaved={onSaved} />
      )}

    </Modal>
  );
}

/**
 * WhatsApp direto do horário (como o botão WHATS que o studio usava), sem sair do sistema:
 * abrir a conversa, mandar uma mensagem pronta já preenchida ou o lembrete com todos os horários do dia.
 * A mensagem entra no campo da conversa para revisar antes de enviar.
 */
function WhatsAppActions({ appointmentId, canAskConfirmation }: { appointmentId: string; canAskConfirmation: boolean }) {
  const navigate = useNavigate();
  const [asked, setAsked] = useState(false);
  async function askConfirmation() {
    setBusy(true);
    setError(null);
    try {
      await api(`/appointments/${appointmentId}/request-confirmation`, { method: 'POST' });
      setAsked(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const [data, setData] = useState<AppointmentMessages | null>(null);
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    if (data) return data;
    const d = await api<AppointmentMessages>(`/appointments/${appointmentId}/messages`);
    setData(d);
    return d;
  }
  async function open(draft?: string) {
    setBusy(true);
    setError(null);
    try {
      const d = await load();
      const conv = await api<{ id: string }>('/whatsapp/conversations', { method: 'POST', body: { phone: d.phone } });
      navigate(`/whatsapp/${conv.id}`, { state: draft ? { draft } : null });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  async function pick() {
    setError(null);
    try {
      await load();
      setPicking(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const list = (data?.messages ?? []).filter((m) => !q.trim() || `${m.title} ${m.text}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="mb-6">
      {error && <Alert>{error}</Alert>}
      <p className="mb-2 text-sm font-medium text-tinta/80">WhatsApp</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => void open()}>
          <MessageCircle className="size-4" /> Abrir conversa
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void pick()}>
          <MessageSquareText className="size-4" /> Mensagem pronta
        </Button>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void load().then((d) => open(d.messages.find((m) => m.key === 'dia')?.text))}
        >
          <CalendarClock className="size-4" /> Lembrete do dia
        </Button>
        {canAskConfirmation && (
          <Button variant="ghost" disabled={busy || asked} onClick={() => void askConfirmation()}>
            <Check className="size-4" /> {asked ? 'Confirmação pedida' : 'Pedir confirmação (Sim/Não)'}
          </Button>
        )}
      </div>
      {asked && (
        <p className="mt-2 text-xs text-tinta/55">
          O lembrete com os botões Sim/Não sai em até 1 minuto. Quando ela tocar em “Sim”, o horário fica confirmado sozinho.
        </p>
      )}
      {picking && data && (
        <Modal title={`Mensagem pronta para ${data.clientName.split(' ')[0]}`} onClose={() => setPicking(false)}>
          <input
            aria-label="Buscar mensagem"
            placeholder="Buscar por nome…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="mb-3 h-11 w-full rounded-xl bg-tinta/[0.05] px-3.5 text-[15px] outline-none focus:bg-white focus:ring-4 focus:ring-rosa/15"
          />
          <ul className="space-y-2">
            {list.map((m) => (
              <li key={m.key}>
                <button
                  type="button"
                  onClick={() => void open(m.text)}
                  className="w-full rounded-2xl bg-fundo p-3 text-left transition hover:bg-rosa-claro/25"
                >
                  <span className="block text-sm font-semibold">{m.title}</span>
                  <span className="mt-1 line-clamp-3 block text-[13px] whitespace-pre-line text-tinta/60">{m.text}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-tinta/45">A mensagem abre no campo da conversa para você revisar e enviar. Os textos se editam em Automações.</p>
        </Modal>
      )}
    </div>
  );
}

/** Observação do horário (salva sozinha ao sair do campo). */
/** Valor do atendimento com desconto (%), como na agenda antiga, e o recibo para imprimir ou mandar em PDF. */
function PriceField({ appointment, onChanged }: { appointment: Appointment; onChanged: (a: Appointment) => void }) {
  const [pct, setPct] = useState(String(appointment.discountPct || ''));
  const [state, setState] = useState<'' | 'salvando' | 'erro'>('');
  async function save() {
    const value = Math.min(100, Math.max(0, Number(pct.replace(/\D/g, '') || 0)));
    if (value === appointment.discountPct) return;
    setState('salvando');
    try {
      onChanged(await api<Appointment>(`/appointments/${appointment.id}`, { method: 'PATCH', body: { discountPct: value } }));
      setState('');
    } catch {
      setState('erro');
    }
  }
  const full = appointment.fullPriceCents;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl bg-fundo p-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{appointment.service.name}</span>
        <span className="block text-sm text-tinta/55">
          {full > 0 ? (
            appointment.discountPct > 0 ? (
              <>
                <s className="text-tinta/40">{formatCents(full)}</s> → <strong className="text-tinta">{formatCents(appointment.priceCents)}</strong> ({appointment.discountPct}% de desconto)
              </>
            ) : (
              formatCents(full)
            )
          ) : (
            'Valor sob consulta'
          )}
          {state === 'salvando' && ' · salvando…'}
          {state === 'erro' && ' · não salvou'}
        </span>
      </span>
      {full > 0 && (
        <label className="flex items-center gap-1.5 text-sm text-tinta/60">
          Desconto
          <span className="relative">
            <input
              inputMode="numeric"
              aria-label="Desconto em porcentagem"
              value={pct}
              placeholder="0"
              onChange={(e) => setPct(e.target.value.replace(/\D/g, '').slice(0, 3))}
              onBlur={() => void save()}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), e.preventDefault())}
              className="h-9 w-16 rounded-lg border border-linha bg-white pr-6 pl-2 text-right tabular-nums outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
            />
            <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs text-tinta/40">%</span>
          </span>
        </label>
      )}
      <a
        href={`/recibo/${appointment.id}?d=${appointment.date}`}
        target="_blank"
        rel="noreferrer"
        className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-medium text-bordo ring-1 ring-linha transition hover:ring-rosa"
      >
        <FileText className="size-4" /> Gerar recibo
      </a>
    </div>
  );
}

/** Produtos que a cliente vai levar: tira o que desistiu e registra a venda (caixa + estoque) de uma vez. */
function AppointmentProducts({ appointment, onChanged }: { appointment: Appointment; onChanged: (a: Appointment) => void }) {
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!appointment.products.length) return null;
  const pending = appointment.products.filter((p) => !p.sold);
  const total = pending.reduce((sum, p) => sum + p.priceCents * p.quantity, 0);
  const run = async (fn: () => Promise<Appointment>) => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await fn());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-6">
      <p className="mb-2 text-sm font-medium text-tinta/80">Produtos</p>
      {error && <Alert>{error}</Alert>}
      <ul className="mb-3 list-card">
        {appointment.products.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {p.name} <span className="text-tinta/50">×{p.quantity}</span>
            </span>
            <span className="tabular-nums text-tinta/70">{formatCents(p.priceCents * p.quantity)}</span>
            {p.sold ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">vendido</span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => api<Appointment>(`/appointments/${appointment.id}/products/${p.id}`, { method: 'DELETE' }))}
                className="text-xs font-medium text-tinta/45 hover:text-bordo"
              >
                Tirar
              </button>
            )}
          </li>
        ))}
      </ul>
      {pending.length > 0 && (
        <div className="rounded-2xl bg-fundo p-3">
          <MethodPicker value={method} onChange={setMethod} />
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => api<Appointment>(`/appointments/${appointment.id}/products/sell`, { method: 'POST', body: { method } }))}
          >
            Registrar venda dos produtos · {formatCents(total)}
          </Button>
          <p className="mt-2 text-xs text-tinta/50">Entra no caixa e sai do estoque.</p>
        </div>
      )}
    </div>
  );
}

function NotesField({ appointment }: { appointment: Appointment }) {
  const [notes, setNotes] = useState(appointment.notes ?? '');
  const [state, setState] = useState<'' | 'salvando' | 'salvo' | 'erro'>('');
  async function save() {
    if (notes === (appointment.notes ?? '')) return;
    setState('salvando');
    try {
      await api(`/appointments/${appointment.id}`, { method: 'PATCH', body: { notes } });
      appointment.notes = notes;
      setState('salvo');
    } catch {
      setState('erro');
    }
  }
  return (
    <div className="mb-6">
      <label htmlFor={`obs-${appointment.id}`} className="mb-1.5 flex items-center justify-between text-sm font-medium text-tinta/80">
        Observação
        <span className="text-xs font-normal text-tinta/45">
          {state === 'salvando' ? 'Salvando…' : state === 'salvo' ? 'Salvo ✓' : state === 'erro' ? 'Não salvou, tente de novo' : ''}
        </span>
      </label>
      <textarea
        id={`obs-${appointment.id}`}
        rows={2}
        value={notes}
        placeholder="Ex.: alergia a henna, vem com a filha, pagou sinal…"
        onChange={(e) => {
          setNotes(e.target.value);
          setState('');
        }}
        onBlur={() => void save()}
        className="w-full resize-y rounded-xl border border-linha bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-rosa focus:ring-4 focus:ring-rosa/15"
      />
    </div>
  );
}
