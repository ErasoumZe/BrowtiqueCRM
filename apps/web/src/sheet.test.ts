import { describe, expect, it } from 'vitest';
import { guessColumns, parseCsv, toImportRows } from './sheet';

describe('parseCsv', () => {
  it('detecta ponto e vírgula e vírgula', () => {
    expect(parseCsv('NOMES;NUMEROS\nAna;32991181088\n')).toEqual([
      ['NOMES', 'NUMEROS'],
      ['Ana', '32991181088'],
    ]);
    expect(parseCsv('nome,telefone\r\n"Silva, Ana",(32) 99118-1088')).toEqual([
      ['nome', 'telefone'],
      ['Silva, Ana', '(32) 99118-1088'],
    ]);
  });
});

describe('guessColumns', () => {
  it('reconhece o cabeçalho do WaSeller', () => {
    expect(guessColumns(['NOMES', 'NUMEROS'])).toEqual({ name: 0, phone: 1, cpf: -1 });
  });
  it('reconhece variações com acento', () => {
    expect(guessColumns(['CPF', 'Número de WhatsApp', 'Nome da cliente'])).toEqual({
      name: 2,
      phone: 1,
      cpf: 0,
    });
  });
});

describe('toImportRows', () => {
  it('converte linhas com o número da linha na planilha e pula as vazias', () => {
    const rows = [
      ['NOMES', 'NUMEROS'],
      ['Ana', 5532991181088],
      ['', ''],
      [' Bia ', '32988887777'],
    ];
    expect(toImportRows(rows, { name: 0, phone: 1, cpf: -1 })).toEqual([
      { line: 2, name: 'Ana', phone: '5532991181088' },
      { line: 4, name: 'Bia', phone: '32988887777' },
    ]);
  });
});
