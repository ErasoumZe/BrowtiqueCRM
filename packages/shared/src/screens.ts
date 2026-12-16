export const SCREENS = ['agenda', 'clientes', 'ficha_clinica', 'servicos_horarios', 'financeiro', 'estoque', 'whatsapp', 'funil'] as const;

export type Screen = (typeof SCREENS)[number];

export const SCREEN_LABELS: Record<Screen, string> = {
  agenda: 'Agenda',
  clientes: 'Clientes',
  ficha_clinica: 'Ficha clínica',
  servicos_horarios: 'Serviços e horários',
  financeiro: 'Caixa',
  estoque: 'Produtos',
  whatsapp: 'WhatsApp',
  funil: 'Funil',
};

export function isScreen(value: string): value is Screen {
  return (SCREENS as readonly string[]).includes(value);
}
