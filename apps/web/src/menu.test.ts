import type { Me } from '@browtique/shared';
import { describe, expect, it } from 'vitest';
import { buildMenu } from './menu';

const base: Me = { id: '1', name: 'Julya', email: 'j@b.com', role: 'user', screens: [] };

describe('buildMenu', () => {
  it('usuária sem telas vê só o Início', () => {
    expect(buildMenu(base)).toEqual([{ to: '/', label: 'Início' }]);
  });

  it('mostra só as telas liberadas, na ordem padrão', () => {
    const menu = buildMenu({ ...base, screens: ['agenda', 'clientes'] });
    expect(menu.map((m) => m.to)).toEqual(['/', '/agenda', '/clientes']);
  });

  it('admin vê também automações, robô, usuárias e permissões', () => {
    const menu = buildMenu({ ...base, role: 'admin', screens: [] });
    expect(menu.map((m) => m.label)).toEqual(['Início', 'Pagamentos', 'Automações', 'Robô', 'Campanhas', 'Atendimento', 'Integrações', 'Usuárias', 'Permissões']);
  });
});
