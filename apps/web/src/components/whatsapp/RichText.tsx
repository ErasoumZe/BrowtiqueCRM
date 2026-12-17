import { Fragment, type ReactNode } from 'react';

/**
 * Texto da mensagem com a formatação do WhatsApp:
 * *negrito*, _itálico_, ~tachado~, ```monoespaçado```, `código`, linhas com "> " (citação),
 * e links clicáveis. O termo buscado continua destacado.
 */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function highlight(text: string, term: string, key: string): ReactNode {
  if (!term) return text;
  const parts = text.split(new RegExp(`(${escapeRe(term)})`, 'gi'));
  return parts.map((p, i) =>
    p.toLowerCase() === term.toLowerCase() ? (
      <mark key={`${key}-${i}`} className="rounded bg-[#ffe08a] px-0.5 text-tinta">
        {p}
      </mark>
    ) : (
      <Fragment key={`${key}-${i}`}>{p}</Fragment>
    ),
  );
}

// Ordem importa: bloco ``` antes de `, link antes dos marcadores (para "_" dentro de URL não virar itálico).
const TOKEN =
  /(```[\s\S]+?```)|(`[^`\n]+`)|(https?:\/\/[^\s<]+[^\s<.,;:!?)"'\]])|(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])|(?<![\w_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\w_])|(?<![\w~])~(?!\s)([^~\n]+?)(?<!\s)~(?![\w~])/g;

function inline(text: string, term: string, key: string, out: boolean): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) nodes.push(highlight(text.slice(last, at), term, `${key}t${n}`));
    const k = `${key}m${n++}`;
    if (m[1]) {
      nodes.push(
        <code key={k} className={`my-0.5 block rounded-md px-2 py-1 font-mono text-[13px] whitespace-pre-wrap ${out ? 'bg-white/10' : 'bg-tinta/[0.05]'}`}>
          {m[1].slice(3, -3)}
        </code>,
      );
    } else if (m[2]) {
      nodes.push(
        <code key={k} className={`rounded px-1 font-mono text-[13px] ${out ? 'bg-white/10' : 'bg-tinta/[0.06]'}`}>
          {m[2].slice(1, -1)}
        </code>,
      );
    } else if (m[3]) {
      nodes.push(
        <a key={k} href={m[3]} target="_blank" rel="noreferrer noopener" className={`break-all underline ${out ? 'text-rosa-claro' : 'text-[#1f6fb2]'}`}>
          {highlight(m[3], term, k)}
        </a>,
      );
    } else if (m[4] !== undefined) {
      nodes.push(<strong key={k}>{inline(m[4], term, k, out)}</strong>);
    } else if (m[5] !== undefined) {
      nodes.push(<em key={k}>{inline(m[5], term, k, out)}</em>);
    } else if (m[6] !== undefined) {
      nodes.push(<s key={k}>{inline(m[6], term, k, out)}</s>);
    }
    last = at + m[0].length;
  }
  if (last < text.length) nodes.push(highlight(text.slice(last), term, `${key}t${n}`));
  return nodes;
}

export function RichText({ text, term = '', out = false }: { text: string; term?: string; out?: boolean }) {
  // Blocos ``` podem ter várias linhas: tratados antes de separar as linhas.
  if (text.includes('```')) return <>{inline(text, term, 'r', out)}</>;
  const lines = text.split('\n');
  return (
    <>
      {lines.map((line, i) => {
        const quote = /^>\s?/.exec(line);
        const content = quote ? line.slice(quote[0].length) : line;
        const body = inline(content, term, `l${i}`, out);
        return (
          <Fragment key={i}>
            {quote ? (
              <span className={`my-0.5 block border-l-[3px] pl-2 ${out ? 'border-white/40 text-white/85' : 'border-tinta/25 text-tinta/75'}`}>{body}</span>
            ) : (
              body
            )}
            {i < lines.length - 1 && !quote && '\n'}
          </Fragment>
        );
      })}
    </>
  );
}

/** Para testes: o texto vira só os pedaços (sem React). */
export const FORMAT_TOKEN = TOKEN;
