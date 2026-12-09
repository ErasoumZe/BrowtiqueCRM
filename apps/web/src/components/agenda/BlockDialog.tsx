import type { Block, Recurrence } from '@browtique/shared';
import { useState, type FormEvent } from 'react';
import { api, errorMessage } from '../../api';
import type { Catalog } from '../../catalog';
import { Modal, Select } from '../Modal';
import { Alert, Button, Field } from '../ui';
import { RepeatField } from './RepeatField';

const ALL = '__todas__';

export function NewBlockDialog({
  catalog,
  date,
  onClose,
  onSaved,
}: {
  catalog: Catalog;
  date: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({ professionalId: '', date, start: '12:00', end: '13:00', reason: '' });
  const [repeat, setRepeat] = useState<Recurrence | null>(null);
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const all = form.professionalId === ALL;
      await api('/blocks', {
        method: 'POST',
        body: { ...form, professionalId: all ? null : form.professionalId, allProfessionals: all, repeat },
      });
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Bloquear horário" onClose={onClose}>
      <form onSubmit={submit}>
        {error && <Alert>{error}</Alert>}
        <Select label="Profissional" required value={form.professionalId} onChange={(e) => set({ professionalId: e.target.value })}>
          <option value="">Escolha</option>
          {catalog.professionals.length > 1 && <option value={ALL}>Todas as profissionais</option>}
          {catalog.professionals
            .filter((p) => p.active)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </Select>
        <div className="grid grid-cols-3 gap-x-3">
          <Field label="Data" type="date" required value={form.date} onChange={(e) => set({ date: e.target.value })} />
          <Field label="Das" type="time" required value={form.start} onChange={(e) => set({ start: e.target.value })} />
          <Field label="Até" type="time" required value={form.end} onChange={(e) => set({ end: e.target.value })} />
        </div>
        <Field label="Motivo (opcional)" placeholder="Limpeza do Studio, almoço, folga, curso…" value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
        <RepeatField value={repeat} onChange={setRepeat} date={form.date} custom={custom} onCustom={setCustom} />
        <Button type="submit" disabled={busy} className="w-full">
          Bloquear
        </Button>
      </form>
    </Modal>
  );
}

export function BlockDetailDialog({
  block,
  professionalName,
  onClose,
  onDeleted,
}: {
  block: Block;
  professionalName: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  async function remove(serie: boolean) {
    try {
      await api(`/blocks/${block.id}${serie ? '?serie=1' : ''}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <Modal title="Bloqueio" onClose={onClose}>
      {error && <Alert>{error}</Alert>}
      <p className="mb-6">
        {professionalName}, {block.start} às {block.end}
        {block.reason ? ` · ${block.reason}` : ''}
        {block.seriesId && <span className="block text-sm text-tinta/50">🔁 Faz parte de um bloqueio que se repete.</span>}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void remove(false)}>Liberar só este</Button>
        {block.seriesId && (
          <Button variant="ghost" onClick={() => window.confirm('Liberar este e todos os próximos desta repetição (de todas as profissionais)?') && void remove(true)}>
            Liberar este e os próximos
          </Button>
        )}
      </div>
    </Modal>
  );
}
