import { useEffect, useId, useState } from 'react';
import { LOGO } from './paths';

/**
 * Abertura depois do login: a logo BROWTIQUE grande no centro, as letras surgem uma a uma (do B ao E)
 * e, no fim, a perninha do Q balança como uma fita ao vento. Clique ou tecla pulam.
 */

// Partes da arte oficial (na ordem do arquivo): cada letra é feita de uma ou mais partes.
const PARTS = LOGO.d.split(/(?=M )/);
const join = (...i: number[]) => i.map((k) => PARTS[k]!).join(' ');
// Q e U vêm juntos na arte (a perninha do Q entra no U): separados por recortes.
const QU = join(0, 8);
const TAIL_Y = 412; // abaixo desta linha, na região do Q/U, é a perninha (a fita)
const QU_SPLIT_X = 1880;

type Letter = { key: string; d: string; clip?: string };
const LETTERS: Letter[] = [
  { key: 'B', d: join(4, 9) },
  { key: 'R', d: join(5) },
  { key: 'O', d: join(1, 10) },
  { key: 'W', d: join(6) },
  { key: 'T', d: join(3) },
  { key: 'I', d: join(7) },
  { key: 'Q', d: QU, clip: 'intro-q' },
  { key: 'U', d: QU, clip: 'intro-u' },
  { key: 'E', d: join(2) },
];

const STAGGER = 0.11; // segundos entre uma letra e a próxima
const LETTER_IN = 0.55;
const WAVE_AT = LETTERS.length * STAGGER + LETTER_IN + 0.05;
// Fita ao vento: a perninha vira tiras finas; cada tira ondula um pouco depois da anterior
// (a onda corre da esquerda para a direita, como vento passando na fita). As pontas quase não mexem.
const STRIPS = 30;
const RIBBON_X0 = 1590;
const RIBBON_X1 = 2110;
const STRIP_LAG = 0.032; // atraso entre tiras (s)
const FLUTTER = 1.5; // duração da ondulação de cada tira (s)
const WAVE_DUR = STRIPS * STRIP_LAG + FLUTTER;
const TOTAL_MS = (WAVE_AT + WAVE_DUR + 0.35) * 1000;
const OUT_MS = 450;

/** Uma letra em camada própria: o mesmo quadro da logo, recortado quando precisa (Q, U e a perninha). */
function Layer({ d, clip, rect: custom, className, style }: { d: string; clip?: string; rect?: { x: number; y: number; width: number; height: number }; className: string; style: React.CSSProperties }) {
  const [, , w, h] = LOGO.viewBox.split(' ').map(Number) as [number, number, number, number];
  const rect =
    clip === 'intro-q' ? { x: 0, y: 0, width: QU_SPLIT_X, height: TAIL_Y }
    : clip === 'intro-u' ? { x: QU_SPLIT_X, y: 0, width: w, height: TAIL_Y }
    : clip === 'tail' ? { x: 0, y: TAIL_Y, width: w, height: h }
    : custom ?? null;
  const id = `intro-clip-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox={LOGO.viewBox} className={`absolute inset-0 size-full overflow-visible ${className}`} style={style} aria-hidden fill="currentColor">
      {rect && (
        <defs>
          <clipPath id={id}>
            <rect {...rect} />
          </clipPath>
        </defs>
      )}
      <path d={d} fillRule="evenodd" clipPath={rect ? `url(#${id})` : undefined} />
    </svg>
  );
}

export function IntroSplash({ onDone }: { onDone: () => void }) {
  const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const t1 = window.setTimeout(() => setLeaving(true), reduced ? 700 : TOTAL_MS);
    return () => window.clearTimeout(t1);
  }, [reduced]);
  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(onDone, OUT_MS);
    return () => window.clearTimeout(t);
  }, [leaving, onDone]);
  useEffect(() => {
    const skip = () => setLeaving(true);
    window.addEventListener('keydown', skip);
    return () => window.removeEventListener('keydown', skip);
  }, []);

  const [, , w, h] = LOGO.viewBox.split(' ').map(Number) as [number, number, number, number];
  return (
    <div
      role="status"
      aria-label="Bem-vinda à Browtique"
      onClick={() => setLeaving(true)}
      className={`fixed inset-0 z-[100] flex cursor-pointer items-center justify-center bg-fundo transition-opacity ease-apple ${leaving ? 'opacity-0' : 'opacity-100'}`}
      style={{ transitionDuration: `${OUT_MS}ms` }}
    >
      <style>{`
        @keyframes intro-letter {
          from { opacity: 0; transform: translateY(18px); }
          to { opacity: 1; transform: none; }
        }
        @keyframes intro-glow {
          from { opacity: 0; transform: scale(0.96); }
          to { opacity: 1; transform: none; }
        }
        .intro-letter { opacity: 0; will-change: opacity, transform; animation: intro-letter ${LETTER_IN}s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
        .intro-wrap { animation: intro-glow 1.2s cubic-bezier(0.32, 0.72, 0, 1) both; }
        /* Cada tira estica e encolhe a partir da linha onde a perninha se prende (essa linha fica parada,
           então a fita nunca se solta); --a é a força da onda naquela tira, maior no meio da fita. */
        @keyframes intro-flutter {
          0% { transform: none; }
          11% { transform: scaleY(calc(1 + var(--a))); }
          24% { transform: scaleY(calc(1 - var(--a) * 0.8)); }
          37% { transform: scaleY(calc(1 + var(--a) * 0.6)); }
          50% { transform: scaleY(calc(1 - var(--a) * 0.42)); }
          63% { transform: scaleY(calc(1 + var(--a) * 0.27)); }
          76% { transform: scaleY(calc(1 - var(--a) * 0.15)); }
          88% { transform: scaleY(calc(1 + var(--a) * 0.06)); }
          100% { transform: none; }
        }
        .intro-strip {
          transform-origin: 50% ${(TAIL_Y / 522) * 100}%;
          will-change: transform;
          animation: intro-flutter ${FLUTTER}s ease-in-out both;
        }
        @media (prefers-reduced-motion: reduce) {
          .intro-letter, .intro-wrap, .intro-strip { animation: none; opacity: 1; }
        }
      `}</style>
      <div className="intro-wrap relative w-[min(86vw,980px)] text-bordo" style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label="Browtique">
        {/* Cada letra é uma camada própria (opacidade e movimento ficam com a placa de vídeo, sem engasgar). */}
        {LETTERS.map((l, i) => (
          <Layer key={l.key} d={l.d} clip={l.clip} className="intro-letter" style={{ animationDelay: `${i * STAGGER}s` }} />
        ))}
        {/* A perninha do Q: surge junto com o Q e depois balança como fita ao vento. */}
        <div className="intro-letter absolute inset-0" style={{ animationDelay: `${6 * STAGGER + 0.08}s` }}>
          {/* Fora da faixa da fita (pontinhas à esquerda/direita): parado. */}
          <Layer d={QU} rect={{ x: 0, y: TAIL_Y, width: RIBBON_X0, height: h }} className="" style={{}} />
          <Layer d={QU} rect={{ x: RIBBON_X1, y: TAIL_Y, width: w, height: h }} className="" style={{}} />
          {Array.from({ length: STRIPS }, (_, i) => {
            const width = (RIBBON_X1 - RIBBON_X0) / STRIPS;
            const t = (i + 0.5) / STRIPS;
            const env = Math.sin(Math.PI * t); // 0 nas pontas, 1 no meio
            return (
              <Layer
                key={i}
                d={QU}
                // Sobra de 4 de cada lado: as tiras se cobrem e não aparece risco entre elas
                rect={{ x: RIBBON_X0 + i * width - 4, y: TAIL_Y, width: width + 8, height: h }}
                className="intro-strip"
                style={{ animationDelay: `${WAVE_AT + i * STRIP_LAG}s`, ['--a' as string]: (0.22 * env).toFixed(3), ['--s' as string]: (7 * env).toFixed(2) }}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

const KEY = 'browtique:abertura';
/** Marca que a abertura deve aparecer (chamado ao entrar com e-mail e senha). */
export const queueIntro = () => sessionStorage.setItem(KEY, '1');
/** Há abertura pedida? (sem consumir: o StrictMode chama duas vezes) */
export const hasIntro = () => sessionStorage.getItem(KEY) === '1';
export const clearIntro = () => sessionStorage.removeItem(KEY);
