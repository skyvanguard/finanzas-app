import { describe, it, expect } from 'vitest';
import { NO_DATE, formatDayMonth, formatDueDate, formatMonth, formatMonthLong } from './dateLabels';

describe('fechas como texto', () => {
  it('día, mes y año', () => {
    expect(formatDueDate('2026-12-28')).toBe('28 dic 2026');
    expect(formatDayMonth('2026-12-05')).toBe('5 dic');
  });

  it('mes corto y mes largo', () => {
    expect(formatMonth('2027-01')).toBe('ene 2027');
    expect(formatMonthLong('2026-12')).toBe('Diciembre 2026');
  });

  it('una fecha o un mes imposibles se muestran como una raya', () => {
    expect(formatDueDate('2026-13-45')).toBe(NO_DATE);
    expect(formatDueDate(undefined)).toBe(NO_DATE);
    expect(formatDayMonth('ayer')).toBe(NO_DATE);
    expect(formatMonth('2026-13')).toBe(NO_DATE);
    expect(formatMonth(null)).toBe(NO_DATE);
    expect(formatMonthLong('diciembre')).toBe(NO_DATE);
  });
});
