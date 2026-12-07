import {
  APPOINTMENT_STATUSES,
  formatPhone,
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
import { ChevronRight } from 'lucide-react';
import { ClientPicker, type ClientChoice } from './ClientPicker';

export interface NewPreset {
  date: string;
  time: string;
  professionalId?: string;
}

function SlotFields({
  catalog,
  professionalId,
  serviceId,
  date,
  time,
  set,
}: {
  catalog: Catalog;
  professionalId: string;
  serviceId: string;
  date: string;
  time: string;
  set: (patch: Partial<{ professionalId: string; serviceId: string; date: string; time: string }>) => void;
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
        <Select label="Serviço" required value={serviceId} onChange={(e) => set({ serviceId: e.target.value })}>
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
      {service && time && (
        <p className="-mt-2 mb-4 text-sm text-tinta/60">
          Termina às {fromMinutes(toMinutes(time) + service.durationMin)}.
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
  const [slot, setSlot] = useState({
    professionalId: preset.professionalId ?? '',
    serviceId: '',
    date: preset.date,
    time: preset.time,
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
          ...slot,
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
  const [slot, setSlot] = useState({
    professionalId: appointment.professional.id,
    serviceId: appointment.service.id,
    date: appointment.date,
    time: appointment.start,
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
    if (Object.keys(changes).length === 0) return onClose();
    void send(changes);
  }

  const setStatus = (status: AppointmentStatus) => void send({ status });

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
