import {
  APPOINTMENT_STATUSES,
  formatCents,
  formatPhone,
  type PaymentMethod,
  fromMinutes,
  STATUS_LABELS,
  toMinutes,
  type Appointment,
  type AppointmentStatus,
} from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api, errorMessage } from '../../api';
import { brDateToIso } from '../../masks';
import type { Catalog } from '../../catalog';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field, Initials } from '../ui';
import { Check, ChevronRight } from 'lucide-react';
import { useAuth } from '../../auth';
import { centsToMoney, moneyToCents } from '../../masks';
import { MethodPicker, MoneyField } from '../finance/EntryDialogs';
import { ClientPicker, type ClientChoice } from './ClientPicker';

/** Pagamento do atendimento: quanto foi pago e registro do restante (só para quem tem o Caixa). */
function PaymentSection({ appointment, onSaved }: { appointment: Appointment; onSaved: () => void }) {
  const remaining = Math.max(0, appointment.priceCents - appointment.paidCents);
  const [amount, setAmount] = useState(remaining > 0 ? centsToMoney(remaining) : '');
  const [method, setMethod] = useState<PaymentMethod>('pix');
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
        body: { appointmentId: appointment.id, amountCents: moneyToCents(amount), method, date: appointment.date },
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
}

export interface Slot {
  professionalId: string;
  serviceId: string;
  date: string;
  time: string;
  /** Duração escolhida na hora de marcar (começa com a do serviço). */
  durationMin: number | null;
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
            set({ serviceId: e.target.value, durationMin: catalog.services.find((s) => s.id === e.target.value)?.durationMin ?? null })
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
        <Field
          label="Duração (minutos)"
          type="number"
          min={5}
          max={600}
          step={5}
          required
          disabled={!service}
          value={durationMin ?? service?.durationMin ?? ''}
          onChange={(e) => set({ durationMin: e.target.value ? Number(e.target.value) : null })}
          hint={service && durationMin !== null && durationMin !== service.durationMin ? `O serviço dura ${service.durationMin} min.` : undefined}
        />
      </div>
      {service && time && (durationMin ?? service.durationMin) > 0 && (
        <p className="-mt-2 mb-4 text-sm text-tinta/60">
          Termina às {fromMinutes(toMinutes(time) + (durationMin ?? service.durationMin))}.
        </p>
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
    durationMin: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!client) {
      setError('Escolha a cliente.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/appointments', {
        method: 'POST',
        body: {
          professionalId: slot.professionalId,
          serviceId: slot.serviceId,
          date: slot.date,
          time: slot.time,
          ...(slotEnd(slot, catalog) ? { endTime: slotEnd(slot, catalog) } : {}),
          ...(client.kind === 'existing'
            ? { clientId: client.client.id }
            : {
                newClient: {
                  name: client.name,
                  phone: client.phone,
                  birthDate: brDateToIso(client.birthDate),
                },
              }),
        },
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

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
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? 'Marcando…' : 'Marcar horário'}
        </Button>
      </form>
    </Modal>
  );
}

export function EditAppointmentDialog({
  catalog,
  appointment,
  onClose,
  onSaved,
}: {
  catalog: Catalog;
  appointment: Appointment;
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
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

  function reschedule(e: FormEvent) {
    e.preventDefault();
    const changes: Record<string, string> = {};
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
  const canReceive = me?.screens.includes('financeiro') ?? false;

  return (
    <Modal title={`${appointment.start}–${appointment.end} · ${appointment.service.name}`} onClose={onClose}>
      {error && <Alert>{error}</Alert>}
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

      {canReceive && appointment.status !== 'cancelado' && (
        <PaymentSection appointment={appointment} onSaved={onSaved} />
      )}

      <form onSubmit={reschedule}>
        <p className="mb-2 text-sm font-medium text-tinta/80">Remarcar</p>
        <SlotFields catalog={catalog} {...slot} set={(p) => setSlot({ ...slot, ...p })} />
        <Button type="submit" disabled={busy} variant="ghost" className="w-full">
          Salvar remarcação
        </Button>
      </form>
    </Modal>
  );
}
