import type { ClientColor, LeadSource } from '@browtique/shared';
import { Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Modal, Select } from './Modal';
import { Alert, Button, Field } from './ui';

/** Opções de cor da agenda (a equipe cria). */
export function useClientColors() {
  const [colors, setColors] = useState<ClientColor[]>([]);
  const reload = useCallback(() => api<ClientColor[]>('/client-colors').then(setColors).catch(() => {}), []);
  useEffect(() => void reload(), [reload]);
  return { colors, reload };
}

/** Opções de origem (de onde conheceu o studio). */
export function useLeadSources() {
  const [sources, setSources] = useState<LeadSource[]>([]);
  const reload = useCallback(() => api<LeadSource[]>('/lead-sources').then(setSources).catch(() => {}), []);
  useEffect(() => void reload(), [reload]);
  return { sources, reload };
}

/** Cardzinho de cores: escolhe a cor da cliente na agenda; "Editar cores" cria, renomeia e tira opções. */
export function ColorPicker({ value, onChange }: { value: string | null; onChange: (colorId: string | null) => void }) {
  const { colors, reload } = useClientColors();
  const [editing, setEditing] = useState(false);
  return (
    <div className="mb-4">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-sm font-medium text-tinta/80">Cor na agenda</span>
        <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 text-[13px] font-medium text-bordo hover:text-bordo-escuro">
          <Pencil className="size-3.5" /> Editar cores
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cor na agenda">
        {colors.map((c) => {
          const on = value === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(on ? null : c.id)}
              className={`inline-flex items-center gap-1.5 rounded-full py-1 pr-3 pl-1.5 text-[13px] font-medium ring-1 transition ${
                on ? 'bg-white shadow-sm ring-2 ring-tinta/70' : 'bg-white/70 ring-linha hover:ring-tinta/30'
              }`}
            >
              <span className="flex size-5 items-center justify-center rounded-full" style={{ background: c.color }}>
                {on && <Check className="size-3 text-white" strokeWidth={3} />}
              </span>
              {c.name}
            </button>
          );
        })}
        {colors.length === 0 && <p className="text-sm text-tinta/50">Nenhuma cor criada. Clique em “Editar cores”.</p>}
      </div>
      {editing && (
        <ColorEditor
          colors={colors}
          onClose={() => setEditing(false)}
          onChanged={async () => {
            await reload();
          }}
        />
      )}
    </div>
  );
}

function ColorEditor({ colors, onClose, onChanged }: { colors: ClientColor[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState('#bb6572');
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Modal title="Cores da agenda" onClose={onClose}>
      <p className="mb-4 text-sm text-tinta/60">Cada cliente pode ter uma cor: o horário dela aparece com essa cor na agenda.</p>
      {error && <Alert>{error}</Alert>}
      <ul className="mb-5 list-card">
        {colors.map((c) => (
          <ColorRow key={c.id} color={c} onSave={(v) => run(() => api(`/client-colors/${c.id}`, { method: 'PATCH', body: v }))} onDelete={() => window.confirm(`Tirar a cor "${c.name}"? As clientes com essa cor ficam sem cor.`) && void run(() => api(`/client-colors/${c.id}`, { method: 'DELETE' }))} />
        ))}
      </ul>
      <p className="mb-2 text-sm font-medium text-tinta/80">Nova cor</p>
      <div className="flex items-end gap-2 [&>div]:mb-0">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Cor" className="h-11 w-12 shrink-0 cursor-pointer rounded-xl border border-linha bg-white p-1" />
        <div className="flex-1">
          <Field label="Nome" placeholder="ex.: Cliente VIP" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <Button
          variant="ghost"
          disabled={!name.trim()}
          onClick={() =>
            void run(async () => {
              await api('/client-colors', { method: 'POST', body: { name, color } });
              setName('');
            })
          }
        >
          <Plus className="size-4" /> Criar
        </Button>
      </div>
    </Modal>
  );
}

function ColorRow({ color, onSave, onDelete }: { color: ClientColor; onSave: (v: { name: string; color: string }) => void; onDelete: () => void }) {
  const [name, setName] = useState(color.name);
  const [hex, setHex] = useState(color.color);
  const changed = name.trim() !== color.name || hex !== color.color;
  return (
    <li className="flex items-center gap-2 px-3 py-2">
      <input type="color" value={hex} onChange={(e) => setHex(e.target.value)} aria-label={`Cor de ${color.name}`} className="h-9 w-10 shrink-0 cursor-pointer rounded-lg border border-linha bg-white p-0.5" />
      <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Nome da cor" className="h-9 min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 text-[15px] outline-none focus:border-linha focus:bg-white" />
      {changed && name.trim() && (
        <button type="button" onClick={() => onSave({ name: name.trim(), color: hex })} className="rounded-full bg-bordo px-3 py-1 text-xs font-medium text-white">
          Salvar
        </button>
      )}
      <button type="button" onClick={onDelete} aria-label={`Tirar ${color.name}`} className="rounded-full p-1.5 text-tinta/40 hover:bg-bordo/[0.06] hover:text-bordo">
        <Trash2 className="size-4" />
      </button>
    </li>
  );
}

const NEW = '__nova__';

/** Origem da cliente: escolhe na lista ou cria uma nova na hora ("+ Nova origem…"). */
export function LeadSourceSelect({ value, onChange, label = 'Origem (de onde conheceu o studio)' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const { sources, reload } = useLeadSources();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const names = sources.map((s) => s.name);

  async function create() {
    setError(null);
    try {
      const created = await api<LeadSource>('/lead-sources', { method: 'POST', body: { name } });
      await reload();
      onChange(created.name);
      setAdding(false);
      setName('');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (adding) {
    return (
      <div className="mb-4">
        <div className="flex items-end gap-2 [&>div]:mb-0">
          <div className="flex-1">
            <Field label="Nova origem" autoFocus placeholder="ex.: Voucher, post no Instagram…" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button variant="ghost" disabled={!name.trim()} onClick={() => void create()}>
            Criar
          </Button>
          <Button variant="quiet" onClick={() => setAdding(false)}>
            Cancelar
          </Button>
        </div>
        {error && <p className="mt-1 text-sm text-bordo">{error}</p>}
      </div>
    );
  }
  return (
    <Select
      label={label}
      value={value}
      onChange={(e) => (e.target.value === NEW ? setAdding(true) : onChange(e.target.value))}
    >
      <option value="">Escolha</option>
      {[...names, ...(value && !names.includes(value) ? [value] : [])].map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
      <option value={NEW}>+ Nova origem…</option>
    </Select>
  );
}
