import { describe, expect, it } from 'vitest';
import {
  addDays,
  appointmentCreateSchema,
  appointmentPatchSchema,
  fromMinutes,
  parsePriceToCents,
  serviceSchema,
  spToUtc,
  toMinutes,
  utcToSp,
  weekdayOf,
  weeklyHoursSchema,
} from './schedule';

describe('fuso de São Paulo', () => {
  it('converte horário local para UTC (UTC−3)', () => {
    expect(spToUtc('2026-12-08', '14:00').toISOString()).toBe('2026-12-08T17:00:00.000Z');
  });
  it('converte de volta com dia da semana', () => {
    expect(utcToSp('2026-12-08T17:00:00.000Z')).toEqual({
      date: '2026-12-08',
      time: '14:00',
      weekday: 2,
    });
  });
  it('trata a virada do dia', () => {
    expect(utcToSp('2026-12-09T01:30:00.000Z')).toMatchObject({ date: '2026-12-08', time: '22:30' });
    expect(spToUtc('2026-12-08', '23:00').toISOString()).toBe('2026-12-09T02:00:00.000Z');
  });
});

describe('datas e minutos', () => {
  it('soma dias atravessando meses', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('dia da semana (0 = domingo)', () => {
    expect(weekdayOf('2026-12-06')).toBe(0);
    expect(weekdayOf('2026-12-08')).toBe(2);
  });
  it('minutos ↔ hora', () => {
    expect(toMinutes('09:30')).toBe(570);
    expect(fromMinutes(570)).toBe('09:30');
  });
});

describe('preço', () => {
  it.each([
    ['120', 12000],
    ['120,50', 12050],
    ['1.250,00', 125000],
    ['R$ 89,9', 8990],
  ])('%s → %i centavos', (raw, cents) => {
    expect(parsePriceToCents(raw)).toBe(cents);
  });
  it('recusa texto', () => {
    expect(parsePriceToCents('abc')).toBeNull();
  });
});

describe('schemas', () => {
  it('serviço exige duração razoável', () => {
    const r = serviceSchema.safeParse({ name: 'Design', durationMin: 0, priceCents: 5000 });
    expect(r.error?.issues[0]?.message).toBe('Duração entre 5 e 600 minutos.');
  });

  it('expediente recusa fim antes do início e dia repetido', () => {
    const bad = weeklyHoursSchema.safeParse([{ weekday: 2, start: '18:00', end: '09:00' }]);
    expect(bad.error?.issues[0]?.message).toBe('O fim precisa ser depois do início.');
    const dup = weeklyHoursSchema.safeParse([
      { weekday: 2, start: '09:00', end: '12:00' },
      { weekday: 2, start: '13:00', end: '18:00' },
    ]);
    expect(dup.error?.issues[0]?.message).toBe('Cada dia aparece uma vez só.');
  });

  it('agendamento exige cliente existente ou nova', () => {
    const base = {
      professionalId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f70',
      serviceId: '3f1c2a4e-8b6d-4c2a-9f1e-2b3c4d5e6f71',
      date: '2026-12-08',
      time: '14:00',
    };
    expect(appointmentCreateSchema.safeParse(base).error?.issues[0]?.message).toBe(
      'Escolha a cliente.',
    );
    const withNew = appointmentCreateSchema.parse({
      ...base,
      newClient: { name: 'Ana', phone: '32991181088', birthDate: '1990-05-10' },
    });
    expect(withNew.newClient?.phone).toBe('+5532991181088');
  });

  it('agendamento valida data e hora', () => {
    const r = appointmentPatchSchema.safeParse({ date: '08/12/2026' });
    expect(r.error?.issues[0]?.message).toBe('Data inválida.');
    expect(appointmentPatchSchema.safeParse({ status: 'atendido' }).success).toBe(true);
  });
});
