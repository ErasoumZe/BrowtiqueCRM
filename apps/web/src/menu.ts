import { SCREEN_LABELS, type Me, type Screen } from '@browtique/shared';

/** Blocos do menu (como nos Ajustes do iPhone): cada bloco é um cartão separado. */
export const MENU_GROUPS = ['inicio', 'atendimento', 'studio', 'comunicacao', 'admin'] as const;
export type MenuGroup = (typeof MENU_GROUPS)[number];

export interface MenuItem {
  to: string;
  label: string;
  group: MenuGroup;
}

export const SCREEN_PATHS: Record<Screen, string> = {
  agenda: '/agenda',
  clientes: '/clientes',
  ficha_clinica: '/ficha-clinica',
  servicos_horarios: '/servicos',
  financeiro: '/caixa',
  estoque: '/estoque',
  whatsapp: '/whatsapp',
  funil: '/funil',
};

/** Ordem e bloco de cada tela. */
const PLACE: Record<string, { group: MenuGroup; order: number }> = {
  '/': { group: 'inicio', order: 0 },
  '/agenda': { group: 'atendimento', order: 1 },
  '/clientes': { group: 'atendimento', order: 2 },
  '/ficha-clinica': { group: 'atendimento', order: 3 },
  '/whatsapp': { group: 'atendimento', order: 4 },
  '/funil': { group: 'atendimento', order: 5 },
  '/servicos': { group: 'studio', order: 6 },
  '/caixa': { group: 'studio', order: 7 },
  '/pagamentos': { group: 'studio', order: 8 },
  '/estoque': { group: 'studio', order: 9 },
  '/galeria': { group: 'studio', order: 9.5 },
  '/automacoes': { group: 'comunicacao', order: 10 },
  '/robo': { group: 'comunicacao', order: 11 },
  '/campanhas': { group: 'comunicacao', order: 12 },
  '/atendimento': { group: 'comunicacao', order: 13 },
  '/integracoes': { group: 'admin', order: 14 },
  '/usuarias': { group: 'admin', order: 15 },
  '/permissoes': { group: 'admin', order: 16 },
};

const item = (to: string, label: string): MenuItem => ({ to, label, group: PLACE[to]?.group ?? 'admin' });

export function buildMenu(me: Me): MenuItem[] {
  const items: MenuItem[] = [item('/', 'Início')];
  for (const screen of me.screens) items.push(item(SCREEN_PATHS[screen], SCREEN_LABELS[screen]));
  // Galeria do studio: toda a equipe.
  items.push(item('/galeria', 'Galeria'));
  if (me.role === 'admin') {
    items.push(
      item('/pagamentos', 'Pagamentos'),
      item('/automacoes', 'Automações'),
      item('/robo', 'Robô'),
      item('/campanhas', 'Campanhas'),
      item('/atendimento', 'Atendimento'),
      item('/integracoes', 'Integrações'),
      item('/usuarias', 'Usuárias'),
      item('/permissoes', 'Permissões'),
    );
  }
  return items.sort((a, b) => (PLACE[a.to]?.order ?? 99) - (PLACE[b.to]?.order ?? 99));
}

/** Itens agrupados em blocos, na ordem do menu (blocos vazios somem). */
export function groupMenu(items: MenuItem[]): MenuItem[][] {
  return MENU_GROUPS.map((g) => items.filter((i) => i.group === g)).filter((g) => g.length > 0);
}
