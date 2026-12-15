import type { ClientColor, LeadSource } from '@browtique/shared';
import { Check, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../api';
import { Modal } from './Modal';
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
export function ColorPicker({
  value,
  onChange,
  defaultNew = false,
}: {
  value: string | null;
  onChange: (colorId: string | null) => void;
  /** Cliente nova: já vem com a cor "Cliente nova" marcada. */
  defaultNew?: boolean;
}) {
  const { colors, reload } = useClientColors();
  const [editing, setEditing] = useState(false);
  const [defaulted, setDefaulted] = useState(false);
  useEffect(() => {
    if (!defaultNew || defaulted || value !== null || !colors.length) return;
    const nova = colors.find((c) => c.role === 'nova');
    setDefaulted(true);
    if (nova) onChange(nova.id);
  }, [defaultNew, defaulted, value, colors, onChange]);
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

const ROLE_HINT: Record<NonNullable<ClientColor['role']>, string> = {
  nova: 'Toda cliente cadastrada começa com esta cor.',
  studio: 'Depois do primeiro atendimento, a cliente nova passa para esta cor.',
  aniversario: 'No dia do aniversário, o horário dela aparece com esta cor na agenda.',
};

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
      {color.role ? (
        <span className="shrink-0 rounded-full bg-offwhite px-2 py-0.5 text-[11px] font-medium text-tinta/55" title={ROLE_HINT[color.role]}>
          automática
        </span>
      ) : (
        <button type="button" onClick={onDelete} aria-label={`Tirar ${color.name}`} className="rounded-full p-1.5 text-tinta/40 hover:bg-bordo/[0.06] hover:text-bordo">
          <Trash2 className="size-4" />
        </button>
      )}
    </li>
  );
}

/**
 * Segmentação da cliente (de onde conheceu o studio), no formato da agenda antiga:
 * um campo que abre a lista com bolinha à direita ("Nenhuma", "Instagram", "TikTok"…), com Fechar e Salvar.
 */
export function LeadSourceSelect({ value, onChange, label = 'Segmentação' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-4">
      <span className="mb-1.5 block text-sm font-medium text-tinta/80">{label}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-linha bg-white px-3.5 text-left text-[15px] outline-none transition hover:border-tinta/25 focus:border-rosa focus:ring-4 focus:ring-rosa/15"
      >
        <span className={value ? '' : 'text-tinta/45'}>{value || 'Nenhuma'}</span>
        <ChevronRight className="size-4 text-tinta/40" />
      </button>
      {open && <SourcePicker value={value} onClose={() => setOpen(false)} onSave={(v) => (onChange(v), setOpen(false))} />}
    </div>
  );
}

function SourcePicker({ value, onClose, onSave }: { value: string; onClose: () => void; onSave: (v: string) => void }) {
  const { sources, reload } = useLeadSources();
  const [choice, setChoice] = useState(value);
  const [editing, setEditing] = useState(false);
  const names = sources.map((s) => s.name);
  // Segmentação antiga que saiu da lista continua aparecendo para quem já tem.
  const options = ['', ...names, ...(value && !names.includes(value) ? [value] : [])];
  return (
    <Modal title="Segmentação" onClose={onClose}>
      <div className="-mt-1 mb-3 flex items-center justify-between gap-2">
        <p className="text-sm text-tinta/55">De onde a cliente conheceu o studio.</p>
        <button type="button" onClick={() => setEditing(true)} className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-bordo hover:text-bordo-escuro">
          <Pencil className="size-3.5" /> Editar segmentações
        </button>
      </div>
      <ul role="radiogroup" aria-label="Segmentação" className="mb-5 list-card">
        {options.map((name) => {
          const on = choice === name;
          return (
            <li key={name || 'nenhuma'}>
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChoice(name)}
                className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] transition ${on ? 'bg-tinta/[0.03]' : 'hover:bg-tinta/[0.02]'}`}
              >
                <span className={name ? '' : 'text-tinta/60'}>{name || 'Nenhuma'}</span>
                <span className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-bordo' : 'border-tinta/35'}`} aria-hidden>
                  {on && <span className="size-2.5 rounded-full bg-bordo" />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={onClose}>
          Fechar
        </Button>
        <Button className="flex-1" disabled={choice === value} onClick={() => onSave(choice)}>
          Salvar
        </Button>
      </div>
      {editing && (
        <SourceEditor
          sources={sources}
          onClose={() => setEditing(false)}
          onChanged={async () => {
            await reload();
          }}
          onCreated={(name) => setChoice(name)}
        />
      )}
    </Modal>
  );
}

function SourceEditor({
  sources,
  onClose,
  onChanged,
  onCreated,
}: {
  sources: LeadSource[];
  onClose: () => void;
  onChanged: () => Promise<void>;
  onCreated: (name: string) => void;
}) {
  const [name, setName] = useState('');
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
    <Modal title="Segmentações" onClose={onClose}>
      <p className="mb-4 text-sm text-tinta/60">De onde a cliente conheceu o studio (Instagram, TikTok, conversa pessoal…). Tirar uma segmentação não muda o cadastro de quem já tem.</p>
      {error && <Alert>{error}</Alert>}
      <ul className="mb-5 list-card">
        {sources.map((s) => (
          <li key={s.id} className="flex items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-[15px]">{s.name}</span>
            <button
              type="button"
              onClick={() => window.confirm(`Tirar a segmentação "${s.name}" da lista?`) && void run(() => api(`/lead-sources/${s.id}`, { method: 'DELETE' }))}
              aria-label={`Tirar ${s.name}`}
              className="rounded-full p-1.5 text-tinta/40 hover:bg-bordo/[0.06] hover:text-bordo"
            >
              <Trash2 className="size-4" />
            </button>
          </li>
        ))}
      </ul>
      <p className="mb-2 text-sm font-medium text-tinta/80">Nova segmentação</p>
      <div className="flex items-end gap-2 [&>div]:mb-0">
        <div className="flex-1">
          <Field label="Nome" placeholder="ex.: Voucher, post no Instagram, feira…" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <Button
          variant="ghost"
          disabled={!name.trim()}
          onClick={() =>
            void run(async () => {
              const created = await api<LeadSource>('/lead-sources', { method: 'POST', body: { name } });
              setName('');
              onCreated(created.name);
            })
          }
        >
          <Plus className="size-4" /> Criar
        </Button>
      </div>
    </Modal>
  );
}
