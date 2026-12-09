import { describe, expect, it } from 'vitest';
import { initialsOf } from './ui';

describe('iniciais do nome', () => {
  it('usa a primeira e a última palavra', () => {
    expect(initialsOf('Loren Freitas')).toBe('LF');
    expect(initialsOf('José Henrique Eveling Gomes')).toBe('JG');
    expect(initialsOf('Julya')).toBe('J');
  });

  it('ignora parênteses, números e símbolos', () => {
    expect(initialsOf('TESTE Sistema (apagar)')).toBe('TA');
    expect(initialsOf('Ana - 2ª vez')).toBe('AV');
    expect(initialsOf('  ')).toBe('');
  });

  it('aceita acentos', () => {
    expect(initialsOf('Élida Ávila')).toBe('ÉÁ');
  });
});
