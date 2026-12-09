import type { Me } from '@browtique/shared';
import { describe, expect, it } from 'vitest';
import { buildMenu, groupMenu } from './menu';

const base: Me = { id: '1', name: 'Julya', email: 'j@b.com', role: 'user', screens: [] };
const labels = (me: Me) => buildMenu(me).map((m) => m.label);

describe('buildMenu', () => {
  it('usuária sem telas vê só o Início', () => {
    expect(buildMenu(base)).toEqual([{ to: '/', label: 'Início', group: 'inicio' }]);
  });

  it('mostra só as telas liberadas, na ordem dos blocos', () => {
    const menu = buildMenu({ ...base, screens: ['financeiro', 'agenda', 'whatsapp', 'clientes'] });
    expect(menu.map((m) => m.to)).toEqual(['/', '/agenda', '/clientes', '/whatsapp', '/caixa']);
  });

  it('admin vê também automações, robô, usuárias e permissões', () => {
    expect(labels({ ...base, role: 'admin', screens: [] })).toEqual([
      'Início',
      'Pagamentos',
      'Automações',
      'Robô',
      'Campanhas',
      'Atendimento',
      'Integrações',
      'Usuárias',
      'Permissões',
    ]);
  });

  it('agrupa em blocos e tira os blocos vazios', () => {
    const grupos = groupMenu(buildMenu({ ...base, screens: ['agenda', 'financeiro'] }));
    expect(grupos.map((g) => g.map((i) => i.label))).toEqual([['Início'], ['Agenda'], ['Caixa']]);
  });
});
