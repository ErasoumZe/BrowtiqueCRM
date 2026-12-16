import { describe, expect, it } from 'vitest';
import {
  clientInputSchema,
  clientPatchSchema,
  formatPhone,
  importRowsSchema,
  isValidCpf,
  normalizeCpf,
  normalizePhone,
  searchKey,
} from './clients';

describe('normalizePhone', () => {
  it.each([
    ['(32) 99118-1088', '+5532991181088'],
    ['32991181088', '+5532991181088'],
    ['5532991181088', '+5532991181088'],
    ['+55 32 99118-1088', '+5532991181088'],
    ['032 99118-1088', '+5532991181088'],
    ['32 9118-1088', '+5532991181088'],
    ['(32) 3215-4000', '+553232154000'],
    ['+351 912 345 678', '+351912345678'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizePhone(raw)).toBe(expected);
  });

  it.each(['', '123', '(32) 1234', 'abc', '+55 00 99118-1088'])('recusa %j', (raw) => {
    expect(normalizePhone(raw)).toBeNull();
  });
});

describe('formatPhone', () => {
  it('formata celular e fixo brasileiros', () => {
    expect(formatPhone('+5532991181088')).toBe('(32) 99118-1088');
    expect(formatPhone('+553232154000')).toBe('(32) 3215-4000');
  });
  it('mantém número estrangeiro', () => {
    expect(formatPhone('+351912345678')).toBe('+351912345678');
  });
});

describe('CPF', () => {
  it('normaliza para dígitos', () => {
    expect(normalizeCpf('529.982.247-25')).toBe('52998224725');
  });
  it.each(['52998224725', '11144477735'])('aceita %s', (cpf) => {
    expect(isValidCpf(cpf)).toBe(true);
  });
  it.each(['52998224724', '11111111111', '123', ''])('recusa %j', (cpf) => {
    expect(isValidCpf(cpf)).toBe(false);
  });
});

describe('searchKey', () => {
  it('ignora acento, maiúsculas e espaços extras', () => {
    expect(searchKey('  José   da  SILVA ')).toBe('jose da silva');
  });
});

describe('clientInputSchema', () => {
  const birthDate = '1990-05-10';

  it('normaliza telefone e CPF', () => {
    expect(
      clientInputSchema.parse({ name: ' Ana ', phone: '(32) 99118-1088', birthDate, cpf: '529.982.247-25' }),
    ).toEqual({ name: 'Ana', phone: '+5532991181088', birthDate, cpf: '52998224725', email: null, city: null, address: null, notes: null, leadSource: null, colorId: null, referredById: null });
  });
  it('CPF vazio vira null', () => {
    expect(clientInputSchema.parse({ name: 'Ana', phone: '32991181088', birthDate, cpf: '' }).cpf).toBeNull();
  });
  it('mensagens em português', () => {
    const phone = clientInputSchema.safeParse({ name: 'Ana', phone: '123', birthDate });
    expect(phone.error?.issues[0]?.message).toBe('Telefone inválido.');
    const cpf = clientInputSchema.safeParse({ name: 'Ana', phone: '32991181088', birthDate, cpf: '123' });
    expect(cpf.error?.issues[0]?.message).toBe('CPF inválido.');
  });
  it('exige data de nascimento válida e no passado', () => {
    const base = { name: 'Ana', phone: '32991181088' };
    expect(clientInputSchema.safeParse(base).error?.issues[0]?.message).toBe(
      'Informe a data de nascimento.',
    );
    for (const bad of ['1990-02-30', '1899-12-31', '2999-01-01', '10/05/1990']) {
      const r = clientInputSchema.safeParse({ ...base, birthDate: bad });
      expect(r.error?.issues[0]?.message).toMatch(/data de nascimento/i);
    }
  });
  it('patch aceita campos soltos', () => {
    expect(clientPatchSchema.parse({ phone: '32991181088' })).toEqual({ phone: '+5532991181088' });
  });
});

describe('importRowsSchema', () => {
  it('limita a 5.000 linhas', () => {
    const rows = Array.from({ length: 5001 }, (_, i) => ({ line: i + 2, name: 'A', phone: '1' }));
    expect(importRowsSchema.safeParse({ rows }).success).toBe(false);
  });
});

describe('perfil opcional da cliente', () => {
  it('ao editar, campo que não veio continua de fora (não apaga o que já existe)', () => {
    expect(clientPatchSchema.parse({ name: 'Ana Souza' })).toEqual({ name: 'Ana Souza' });
    expect(clientPatchSchema.parse({ email: '' })).toEqual({ email: null });
  });
});
