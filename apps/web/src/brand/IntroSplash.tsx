import { useEffect, useState } from 'react';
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
const LETTERS_DONE = LETTERS.length * STAGGER + LETTER_IN;
// Ordem: as letras surgem → um reflexo de luz (champanhe) atravessa a palavra devagar → a perninha do Q balança.
const SHINE_AT = LETTERS_DONE - 0.15;
const SHINE_DUR = 3.4; // bem lento e suave: um reflexo de joia, não um flash
const WAVE_AT = SHINE_AT + SHINE_DUR - 0.5; // a fita começa a balançar quando o reflexo está saindo
const WAVE_DUR = 1.3;
const TOTAL_MS = (WAVE_AT + WAVE_DUR + 0.4) * 1000;
// A própria logo serve de máscara: o brilho só aparece em cima das letras.
const LOGO_MASK = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='${LOGO.viewBox}'><path fill-rule='evenodd' d='${LOGO.d}'/></svg>`,
)}")`;
const OUT_MS = 450;

/** Uma letra em camada própria: o mesmo quadro da logo, recortado quando precisa (Q, U e a perninha). */
function Layer({ d, clip, className, style }: { d: string; clip?: string; className: string; style: React.CSSProperties }) {
  const [, , w, h] = LOGO.viewBox.split(' ').map(Number) as [number, number, number, number];
  const rect =
    clip === 'intro-q' ? { x: 0, y: 0, width: QU_SPLIT_X, height: TAIL_Y }
    : clip === 'intro-u' ? { x: QU_SPLIT_X, y: 0, width: w, height: TAIL_Y }
    : clip === 'tail' ? { x: 0, y: TAIL_Y, width: w, height: h }
    : null;
  const id = `intro-clip-${clip}`;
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

  const [, , w, h] = LOGO.viewBox.split(' ').map(Number);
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
        /* Glow: um halo rosado bem suave em volta da logo, que acende e apaga junto com o reflexo. */
        @keyframes intro-halo {
          0%, 100% { filter: drop-shadow(0 0 0 rgba(187, 101, 114, 0)); }
          55% { filter: drop-shadow(0 0 18px rgba(187, 101, 114, 0.12)); }
        }
        .intro-halo { animation: intro-halo ${SHINE_DUR}s ease-in-out ${SHINE_AT}s both; }
        /* Fita ao vento: inclina e estica a perninha do Q a partir da linha onde ela se prende
           (essa linha não se mexe, então a fita nunca se solta do Q nem do U); o balanço vai morrendo. */
        @keyframes intro-ribbon {
          0% { transform: none; }
          16% { transform: skewX(-9deg) scaleY(1.1); }
          36% { transform: skewX(6deg) scaleY(0.93); }
          56% { transform: skewX(-3.5deg) scaleY(1.05); }
          76% { transform: skewX(1.5deg) scaleY(0.98); }
          100% { transform: none; }
        }
        .intro-ribbon {
          transform-origin: ${(1760 / 2418) * 100}% ${(TAIL_Y / 522) * 100}%;
          will-change: transform;
          animation: intro-ribbon ${WAVE_DUR}s ease-in-out ${WAVE_AT}s both;
        }
        @keyframes intro-shine {
          from { background-position: 135% 0; opacity: 1; }
          85% { opacity: 1; }
          to { background-position: -35% 0; opacity: 0; }
        }
        .intro-shine {
          -webkit-mask: ${LOGO_MASK} center / 100% 100% no-repeat;
          mask: ${LOGO_MASK} center / 100% 100% no-repeat;
          background-image: linear-gradient(
            105deg,
            transparent 0%,
            transparent 30%,
            rgba(255, 238, 220, 0.08) 38%,
            rgba(255, 244, 230, 0.32) 46%,
            rgba(255, 248, 238, 0.5) 50%,
            rgba(255, 244, 230, 0.32) 54%,
            rgba(255, 238, 220, 0.08) 62%,
            transparent 70%,
            transparent 100%
          );
          background-size: 280% 100%;
          background-repeat: no-repeat;
          opacity: 0;
          will-change: background-position, opacity;
          animation: intro-shine ${SHINE_DUR}s cubic-bezier(0.37, 0, 0.63, 1) ${SHINE_AT}s both;
        }
        @media (prefers-reduced-motion: reduce) {
          .intro-shine { display: none; }
          .intro-halo { animation: none; }
          .intro-letter, .intro-wrap, .intro-ribbon { animation: none; opacity: 1; }
        }
      `}</style>
      <div className="intro-wrap relative w-[min(86vw,980px)] text-bordo" style={{ aspectRatio: `${w} / ${h}` }} role="img" aria-label="Browtique">
        <div className="intro-halo absolute inset-0">
        {/* Cada letra é uma camada própria (opacidade e movimento ficam com a placa de vídeo, sem engasgar). */}
        {LETTERS.map((l, i) => (
          <Layer key={l.key} d={l.d} clip={l.clip} className="intro-letter" style={{ animationDelay: `${i * STAGGER}s` }} />
        ))}
        {/* A perninha do Q: surge junto com o Q e depois balança como fita ao vento. */}
        <div className="intro-ribbon absolute inset-0">
          <Layer d={QU} clip="tail" className="intro-letter" style={{ animationDelay: `${6 * STAGGER + 0.08}s` }} />
        </div>
        {/* Reflexo de luz por cima das letras. */}
        <div className="intro-shine pointer-events-none absolute inset-0" aria-hidden />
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
