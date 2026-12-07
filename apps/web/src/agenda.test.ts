import { describe, expect, it } from 'vitest';
import { dayBounds, slotsBetween, weekDates } from './agenda';

describe('weekDates', () => {
  it('semana de domingo a sábado contendo a data', () => {
    expect(weekDates('2026-12-08')).toEqual([
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);
  });
});

describe('dayBounds', () => {
  const studio = [
    { weekday: 2, start: '09:30', end: '19:00' },
    { weekday: 6, start: '08:00', end: '14:15' },
  ];
  it('usa o expediente do studio arredondado para a hora cheia', () => {
    expect(dayBounds(studio, [2])).toEqual({ start: 9 * 60, end: 19 * 60 });
    expect(dayBounds(studio, [2, 6])).toEqual({ start: 8 * 60, end: 19 * 60 });
    expect(dayBounds(studio, [6])).toEqual({ start: 8 * 60, end: 15 * 60 });
  });
  it('sem expediente cadastrado mostra das 8h às 20h', () => {
    expect(dayBounds([], [2])).toEqual({ start: 8 * 60, end: 20 * 60 });
  });
});

describe('slotsBetween', () => {
  it('fatias de 15 minutos', () => {
    expect(slotsBetween(540, 600)).toEqual([540, 555, 570, 585]);
  });
});
