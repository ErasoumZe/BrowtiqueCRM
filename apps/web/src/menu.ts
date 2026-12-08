import { SCREEN_LABELS, type Me, type Screen } from '@browtique/shared';

export interface MenuItem {
  to: string;
  label: string;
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

export function buildMenu(me: Me): MenuItem[] {
  const items: MenuItem[] = [{ to: '/', label: 'Início' }];
  for (const screen of me.screens) {
    items.push({ to: SCREEN_PATHS[screen], label: SCREEN_LABELS[screen] });
  }
  if (me.role === 'admin') {
    items.push(
      { to: '/pagamentos', label: 'Pagamentos' },
      { to: '/automacoes', label: 'Automações' },
      { to: '/robo', label: 'Robô' },
      { to: '/campanhas', label: 'Campanhas' },
      { to: '/atendimento', label: 'Atendimento' },
      { to: '/integracoes', label: 'Integrações' },
      { to: '/usuarias', label: 'Usuárias' },
      { to: '/permissoes', label: 'Permissões' },
    );
  }
  return items;
}
