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
    { weekday: 6, start: '06:00', end: '21:15' },
  ];
  it('mostra sempre das 07:00 às 20:00, e mais se o expediente do studio passar disso', () => {
    expect(dayBounds(studio, [2])).toEqual({ start: 7 * 60, end: 20 * 60 });
    expect(dayBounds(studio, [6])).toEqual({ start: 6 * 60, end: 22 * 60 });
  });
  it('sem expediente cadastrado mostra das 7h às 20h', () => {
    expect(dayBounds([], [2])).toEqual({ start: 7 * 60, end: 20 * 60 });
  });
});

describe('slotsBetween', () => {
  it('fatias de 30 minutos', () => {
    expect(slotsBetween(540, 660)).toEqual([540, 570, 600, 630]);
  });
});
