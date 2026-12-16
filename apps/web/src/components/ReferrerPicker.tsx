import { formatPhone, type Client, type ClientList } from "@browtique/shared";
import { Gift, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { Initials } from "./ui";

export type Referrer = { id: string; name: string } | null;

/**
 * "Quem indicou": aparece com a segmentação Indicação ou Voucher. A busca é igual à da agenda:
 * nome (sem precisar de acento) ou telefone (inteiro, começo ou final, com 3 dígitos ou mais).
 */
export function ReferrerPicker({
  value,
  onChange,
  excludeId,
}: {
  value: Referrer;
  onChange: (value: Referrer) => void;
  /** A própria cliente (não pode indicar a si mesma). */
  excludeId?: string;
}) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Client[]>([]);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      api<ClientList>(`/clients?q=${encodeURIComponent(q)}`)
        .then((list) =>
          setResults(list.items.filter((c) => c.id !== excludeId).slice(0, 6)),
        )
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [q, excludeId]);

  return (
    <div className="mb-4">
      <span className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-tinta/80">
        <Gift className="size-3.5" strokeWidth={2} /> Quem indicou (opcional)
      </span>
      {value ? (
        <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-2 ring-1 ring-linha">
          <Initials name={value.name} className="size-8 text-xs" />
          <span className="min-w-0 flex-1 truncate font-medium">
            {value.name}
          </span>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={`Tirar ${value.name} de quem indicou`}
            className="rounded-full p-1.5 text-tinta/45 hover:bg-bordo/[0.06] hover:text-bordo"
          >
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <>
          <input
            aria-label="Buscar quem indicou"
            placeholder="Nome ou telefone de quem indicou"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-11 w-full rounded-xl border border-linha bg-white px-3.5 text-[15px] outline-none focus:border-rosa"
          />
          {results.length > 0 && (
            <ul className="mt-1 list-card">
              {results.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-fundo"
                    onClick={() => {
                      onChange({ id: c.id, name: c.name });
                      setQ("");
                      setResults([]);
                    }}
                  >
                    <Initials name={c.name} className="size-8 text-xs" />
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {c.name}
                    </span>
                    <span className="text-sm text-tinta/50">
                      {formatPhone(c.phone)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
