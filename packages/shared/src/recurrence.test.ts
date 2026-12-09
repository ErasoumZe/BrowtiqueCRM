import { describe, expect, it } from 'vitest';
import { describeRecurrence, recurrenceDates, recurrenceSchema } from './recurrence';

const r = (v: unknown) => recurrenceSchema.parse(v);

describe('repetição estilo iPhone', () => {
  it('todos os dias, 3 vezes', () => {
    expect(recurrenceDates('2026-12-09', r({ freq: 'diaria', end: { type: 'vezes', count: 3 } }))).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
  });
  it('pula dias fechados sem contar como vez', () => {
    const domingo = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 0;
    expect(recurrenceDates('2026-12-12', r({ freq: 'diaria', end: { type: 'vezes', count: 2 } }), domingo)).toEqual(['2026-12-12', '2026-12-14']);
  });
  it('a cada 2 semanas até uma data', () => {
    expect(recurrenceDates('2026-12-09', r({ freq: 'semanal', interval: 2, end: { type: 'data', until: '2027-01-10' } }))).toEqual([
      '2026-12-09',
      '2026-12-23',
      '2027-01-06',
    ]);
  });
  it('semanal em terça e quinta, começando numa quarta', () => {
    expect(recurrenceDates('2026-12-09', r({ freq: 'semanal', weekdays: [2, 4], end: { type: 'vezes', count: 3 } }))).toEqual([
      '2026-12-10',
      '2026-12-15',
      '2026-12-17',
    ]);
  });
  it('todo mês pula o mês sem dia 31', () => {
    expect(recurrenceDates('2027-01-31', r({ freq: 'mensal', end: { type: 'vezes', count: 3 } }))).toEqual(['2027-01-31', '2027-03-31', '2027-05-31']);
  });
  it('nunca termina = até um ano', () => {
    const datas = recurrenceDates('2026-12-09', r({ freq: 'semanal' }));
    expect(datas).toHaveLength(53);
    expect(datas.at(-1)! <= '2027-12-09').toBe(true);
  });
  it('texto como no iPhone', () => {
    expect(describeRecurrence(null)).toBe('Nunca');
    expect(describeRecurrence(r({ freq: 'semanal', interval: 2 }))).toBe('A cada 2 semanas');
    expect(describeRecurrence(r({ freq: 'semanal', weekdays: [4, 2], end: { type: 'vezes', count: 4 } }))).toBe('Todas as semanas na terça e quinta, 4 vezes');
    expect(describeRecurrence(r({ freq: 'mensal', end: { type: 'data', until: '2027-06-30' } }))).toBe('Todos os meses, até 30/06/2027');
  });
});
