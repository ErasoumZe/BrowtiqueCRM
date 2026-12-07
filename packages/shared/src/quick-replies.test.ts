import { describe, expect, it } from 'vitest';
import {
  isEditableReply,
  matchQuickReplies,
  mediaKindFromMime,
  quickReplySchema,
  renderTemplate,
} from './quick-replies';

describe('respostas rápidas', () => {
  it('troca as variáveis pelo nome da cliente e da atendente', () => {
    const t = 'Oi #primeiroNome! Aqui é a #atendente. Seu nome completo é #nome?';
    expect(renderTemplate(t, { nome: 'Ana Souza', atendente: 'Julya Lima' })).toBe(
      'Oi Ana! Aqui é a Julya. Seu nome completo é Ana Souza?',
    );
  });

  it('sem nome, a variável some sem deixar espaço sobrando', () => {
    expect(renderTemplate('Oi #primeiroNome, tudo bem?', { nome: null, atendente: null })).toBe('Oi, tudo bem?');
    expect(renderTemplate('#primeiroNome', { nome: '  ', atendente: null })).toBe('');
  });

  it('normaliza o atalho e recusa acento e espaço', () => {
    const base = { title: 'Preços', steps: [{ kind: 'texto', text: 'oi' }] };
    expect(quickReplySchema.parse({ ...base, shortcut: '/Precos' }).shortcut).toBe('precos');
    expect(quickReplySchema.safeParse({ ...base, shortcut: 'preços' }).error?.issues[0]?.message).toMatch(/sem acento/);
    expect(quickReplySchema.safeParse({ ...base, shortcut: 'p' }).success).toBe(false);
  });

  it('exige pelo menos uma parte e no máximo 10', () => {
    const base = { title: 'x', shortcut: 'xx' };
    expect(quickReplySchema.safeParse({ ...base, steps: [] }).success).toBe(false);
    const eleven = Array.from({ length: 11 }, () => ({ kind: 'texto', text: 'a' }));
    expect(quickReplySchema.safeParse({ ...base, steps: eleven }).success).toBe(false);
  });

  it('só texto de uma parte vai para edição', () => {
    expect(isEditableReply({ steps: [{ kind: 'texto', text: 'a' }] })).toBe(true);
    expect(isEditableReply({ steps: [{ kind: 'texto', text: 'a' }, { kind: 'texto', text: 'b' }] })).toBe(false);
  });

  it('busca pelo atalho ou título, sem acento, atalho primeiro e depois mais usadas', () => {
    const list = [
      { shortcut: 'endereco', title: 'Endereço do studio', usageCount: 3 },
      { shortcut: 'pos-design', title: 'Cuidados pós design', usageCount: 9 },
      { shortcut: 'precos', title: 'Tabela de preços', usageCount: 1 },
      { shortcut: 'pix', title: 'Chave pix', usageCount: 20 },
    ];
    expect(matchQuickReplies(list, '/p').map((r) => r.shortcut)).toEqual(['pix', 'pos-design', 'precos']);
    expect(matchQuickReplies(list, 'endereço').map((r) => r.shortcut)).toEqual(['endereco']);
    expect(matchQuickReplies(list, 'precos').map((r) => r.shortcut)).toEqual(['precos']);
  });

  it('classifica a mídia pelo tipo', () => {
    expect(mediaKindFromMime('image/png')).toBe('imagem');
    expect(mediaKindFromMime('image/gif')).toBe('documento');
    expect(mediaKindFromMime('audio/ogg')).toBe('audio');
    expect(mediaKindFromMime('application/pdf')).toBe('documento');
  });
});
