import type { Professional } from '@browtique/shared';
import { Check, ChevronRight, Users } from 'lucide-react';
import { useState } from 'react';
import { Modal } from './Modal';
import { Button } from './ui';

/** Resumo curto: "Todas as profissionais", "Todas menos Elisangela", "Só Julya e Yara", "Nenhuma". */
export function scopeSummary(value: string[] | null, professionals: Pick<Professional, 'id' | 'name'>[]): string {
  if (value === null) return 'Todas as profissionais';
  if (value.length === 0) return 'Nenhuma profissional (cada uma manda à mão)';
  const first = (id: string) => professionals.find((p) => p.id === id)?.name.split(' ')[0] ?? '?';
  const list = (ids: string[]) => (ids.length === 1 ? ids[0]! : `${ids.slice(0, -1).join(', ')} e ${ids.at(-1)}`);
  const out = professionals.filter((p) => !value.includes(p.id));
  if (out.length > 0 && out.length <= 2 && value.length > out.length) return `Todas menos ${list(out.map((p) => p.name.split(' ')[0]!))}`;
  return `Só ${list(value.map(first))}`;
}

/**
 * Uma linha só ("Vale para: Todas as profissionais ›"); tocando, abre a lista com caixinhas.
 * null = todas (inclusive as que entrarem depois); [] = nenhuma.
 */
export function ProfessionalScope({
  value,
  professionals,
  onSave,
}: {
  value: string[] | null;
  professionals: Pick<Professional, 'id' | 'name'>[];
  onSave: (value: string[] | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[] | null>(value);
  const all = draft === null;
  const picked = (id: string) => all || draft!.includes(id);
  const toggle = (id: string) => {
    const current = all ? professionals.map((p) => p.id) : draft!;
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    setDraft(next.length === professionals.length ? null : next);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setDraft(value);
          setOpen(true);
        }}
        className="mb-4 flex w-full items-center gap-3 rounded-2xl bg-tinta/[0.03] px-4 py-3 text-left ring-1 ring-linha/70 transition hover:bg-tinta/[0.05]"
      >
        <Users className="size-4 shrink-0 text-bordo" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="text-tinta/55">Vale para: </span>
          <b className="font-medium">{scopeSummary(value, professionals)}</b>
        </span>
        <ChevronRight className="size-4 shrink-0 text-tinta/40" />
      </button>
      {open && (
        <Modal title="De quais profissionais?" onClose={() => setOpen(false)}>
          <p className="-mt-1 mb-3 text-sm text-tinta/60">
            A mensagem sai só para os horários das profissionais marcadas. Quem fica de fora manda as mensagens da agenda dela à mão.
          </p>
          <ul className="mb-4 list-card" role="group" aria-label="Profissionais">
            <li>
              <button
                type="button"
                role="checkbox"
                aria-checked={all}
                onClick={() => setDraft(all ? [] : null)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left font-medium"
              >
                Todas as profissionais
                <Box on={all} />
              </button>
            </li>
            {professionals.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={picked(p.id)}
                  onClick={() => toggle(p.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                >
                  {p.name}
                  <Box on={picked(p.id)} />
                </button>
              </li>
            ))}
          </ul>
          <p className="mb-4 text-sm text-tinta/60">Fica assim: <b>{scopeSummary(draft, professionals)}</b></p>
          <div className="flex gap-2">
            <Button variant="ghost" className="flex-1" onClick={() => setOpen(false)}>
              Fechar
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                onSave(draft);
                setOpen(false);
              }}
            >
              Salvar
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function Box({ on }: { on: boolean }) {
  return (
    <span
      className={`flex size-5 shrink-0 items-center justify-center rounded-md border-2 ${on ? 'border-bordo bg-bordo text-white' : 'border-tinta/35'}`}
      aria-hidden
    >
      {on && <Check className="size-3.5" strokeWidth={3} />}
    </span>
  );
}
