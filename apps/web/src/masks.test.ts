import { describe, expect, it } from 'vitest';
import { brDateToIso, centsToMoney, isoToBrDate, maskBrDate, maskCpf, maskMoney, maskPhone, moneyToCents } from './masks';

describe('maskMoney', () => {
  it.each([
    ['', ''],
    ['5', 'R$ 0,05'],
    ['65', 'R$ 0,65'],
    ['6500', 'R$ 65,00'],
    ['125050', 'R$ 1.250,50'],
    ['R$ 65,001', 'R$ 650,01'],
  ])('%j → %j', (raw, masked) => {
    expect(maskMoney(raw)).toBe(masked);
  });
  it('converte para centavos e de volta', () => {
    expect(moneyToCents('R$ 1.250,50')).toBe(125050);
    expect(moneyToCents('')).toBe(0);
    expect(centsToMoney(6500)).toBe('R$ 65,00');
  });
});

describe('maskPhone', () => {
  it.each([
    ['3', '(3'],
    ['32', '(32'],
    ['329', '(32) 9'],
    ['329852', '(32) 9852'],
    ['3298525', '(32) 9852-5'],
    ['3232154000', '(32) 3215-4000'],
    ['32985255306', '(32) 98525-5306'],
    ['(32) 98525-53069999', '(32) 98525-5306'],
    ['', ''],
  ])('%j → %j', (raw, masked) => {
    expect(maskPhone(raw)).toBe(masked);
  });

  it('não mexe em número estrangeiro', () => {
    expect(maskPhone('+351 912 345 678')).toBe('+351 912 345 678');
  });
});

describe('maskCpf', () => {
  it.each([
    ['529', '529'],
    ['5299', '529.9'],
    ['5299822', '529.982.2'],
    ['52998224725', '529.982.247-25'],
    ['529.982.247-2599', '529.982.247-25'],
  ])('%j → %j', (raw, masked) => {
    expect(maskCpf(raw)).toBe(masked);
  });
});

describe('maskBrDate', () => {
  it.each([
    ['1', '1'],
    ['10', '10'],
    ['100', '10/0'],
    ['1005', '10/05'],
    ['100519', '10/05/19'],
    ['10051990', '10/05/1990'],
    ['10/05/19901', '10/05/1990'],
  ])('%j → %j', (raw, masked) => {
    expect(maskBrDate(raw)).toBe(masked);
  });
});

describe('conversão de datas', () => {
  it('dd/mm/aaaa ↔ aaaa-mm-dd', () => {
    expect(brDateToIso('10/05/1990')).toBe('1990-05-10');
    expect(isoToBrDate('1990-05-10')).toBe('10/05/1990');
  });
  it('data incompleta vira vazio', () => {
    expect(brDateToIso('10/05/19')).toBe('');
    expect(isoToBrDate(null)).toBe('');
  });
});
