import { MONOGRAM } from './paths';

/**
 * Fundo das conversas no estilo "rabiscos" do WhatsApp, com o universo do studio:
 * o B do logo, pinça, lápis, escovinha, sobrancelha, cílios, espelho, pincel, sérum,
 * batom, régua de sobrancelha, corações e brilhos. Traço fino bordô bem claro sobre off-white.
 */
const TILE = 320;

// Cada desenho cabe numa caixa de ~40×40 centrada em (0,0).
const MOTIFS: Record<string, string> = {
  pinca: `<circle cx="0" cy="-17" r="2"/><path d="M-1 -16 C-5 -5 -6 6 -2 18 M1 -16 C5 -5 6 6 2 18"/>`,
  lapis: `<path d="M-3 -19 h6 v27 l-3 9 l-3 -9 z M-3 8 h6 M-1.2 13.5 h2.4"/>`,
  escovinha: `<path d="M0 -20 V20 M-5 -19 L5 -16 L-5 -13 L5 -10 L-5 -7 L5 -4 L-5 -1 L5 2"/>`,
  sobrancelha: `<path class="f" d="M-21 7 C-13 -6 6 -11 21 -2 C8 -5 -7 -2 -21 7 Z"/>`,
  cilios: `<path d="M-17 -1 C-9 8 9 8 17 -1 M-12 3 l-4 -6 M-6 5.5 l-2 -7 M0 6.5 v-7.5 M6 5.5 l2 -7 M12 3 l4 -6"/>`,
  espelho: `<circle cx="0" cy="-7" r="11"/><path d="M-6 -12 a7 7 0 0 1 6 -3 M0 4 V19 M-2.5 19 h5"/>`,
  pincel: `<path d="M-3.5 -2 h7 v6 h-7 z M0 4 V20 M-3.5 -2 C-7 -10 -3 -19 0 -21 C3 -19 7 -10 3.5 -2"/>`,
  serum: `<path d="M-7 -3 h14 v19 a3 3 0 0 1 -3 3 h-8 a3 3 0 0 1 -3 -3 z M-3 -3 v-4 h6 v4 M-2.5 -7 v-6 a2.5 2.5 0 0 1 5 0 v6 M-4 6 h8"/>`,
  batom: `<path d="M-5.5 3 h11 v16 h-11 z M-4.5 3 v-10 l9 -6 v16 M-5.5 8 h11"/>`,
  regua: `<path d="M-20 -4 h40 v8 h-40 z M-15 -4 v4 M-10 -4 v2.5 M-5 -4 v4 M0 -4 v2.5 M5 -4 v4 M10 -4 v2.5 M15 -4 v4"/>`,
  brilho: `<path class="f" d="M0 -9 C1 -2 2 -1 9 0 C2 1 1 2 0 9 C-1 2 -2 1 -9 0 C-2 -1 -1 -2 0 -9 Z"/>`,
  brilhoP: `<path class="f" d="M0 -5 C.6 -1.2 1.2 -.6 5 0 C1.2 .6 .6 1.2 0 5 C-.6 1.2 -1.2 .6 -5 0 C-1.2 -.6 -.6 -1.2 0 -5 Z"/>`,
  coracao: `<path d="M0 7 C-9 0 -10 -6 -6 -8.5 C-3 -10 0 -7 0 -5.5 C0 -7 3 -10 6 -8.5 C10 -6 9 0 0 7 Z"/>`,
  b: `<path class="f" transform="scale(0.05) translate(${-530 / 2} ${-730 / 2})" d="${MONOGRAM.d}" fill-rule="evenodd"/>`,
};

// [desenho, x, y, rotação, escala] — espalhados para a emenda entre ladrilhos não aparecer.
const LAYOUT: [keyof typeof MOTIFS, number, number, number, number][] = [
  ['b', 38, 42, -12, 1],
  ['pinca', 112, 34, 28, 1],
  ['brilho', 168, 70, 0, 1],
  ['sobrancelha', 232, 40, -8, 1],
  ['lapis', 292, 74, -38, 0.95],
  ['cilios', 52, 118, 10, 1],
  ['coracao', 118, 112, -14, 1],
  ['espelho', 196, 132, 18, 1],
  ['brilhoP', 262, 128, 0, 1],
  ['escovinha', 30, 196, 35, 1],
  ['serum', 96, 186, -10, 1],
  ['b', 160, 214, 14, 0.85],
  ['regua', 238, 202, -24, 0.9],
  ['brilhoP', 300, 186, 0, 1.2],
  ['pincel', 52, 272, -28, 1],
  ['sobrancelha', 128, 266, 168, 0.85],
  ['batom', 200, 282, 22, 1],
  ['coracao', 268, 262, 12, 0.85],
  ['brilho', 300, 300, 0, 0.7],
  ['cilios', 300, 18, -20, 0.8],
];

function svg(color: string, opacity: number): string {
  // Desenho perto da borda é repetido do outro lado: a emenda entre os ladrilhos some.
  const near = (v: number) => [0, -TILE, TILE].filter((d) => v + d > -26 && v + d < TILE + 26);
  const items = LAYOUT.flatMap(([m, x, y, r, s]) =>
    near(x).flatMap((dx) =>
      near(y).map((dy) => `<g transform="translate(${x + dx} ${y + dy}) rotate(${r}) scale(${s})">${MOTIFS[m]}</g>`),
    ),
  ).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}" viewBox="0 0 ${TILE} ${TILE}"><style>g{fill:none;stroke:${color};stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.f{fill:${color};stroke:none}</style><g opacity="${opacity}">${items}</g></svg>`;
}

/** Fundo para usar em `background-image`. */
export const CHAT_PATTERN = `url("data:image/svg+xml,${encodeURIComponent(svg('#590725', 0.11))}")`;
export const CHAT_PATTERN_SIZE = `${TILE}px ${TILE}px`;
