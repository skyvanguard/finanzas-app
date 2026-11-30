import { describe, it, expect, afterEach, vi } from 'vitest';
import { getAccountName, getCategoryName, groupByDate } from './dataHelpers';
import { formatDate, getDaysUntil, getLocalDate, getLocalDateTime } from './dateHelpers';

describe('búsquedas sobre las listas', () => {
  const accounts = [{ id: 1, name: 'Banco', balance: 100 }, { id: 2, name: 'Efectivo' }];

  it('devuelve el nombre o vacío si no existe', () => {
    expect(getAccountName(accounts, 1)).toBe('Banco');
    expect(getAccountName(accounts, 99)).toBe('');
    expect(getCategoryName([{ id: 3, name: 'Comida' }], 3)).toBe('Comida');
    expect(getCategoryName(undefined, 3)).toBe('');
  });

  it('agrupa movimientos por fecha', () => {
    const transactions = [{ id: 1, date: '2026-11-01' }, { id: 2, date: '2026-11-02' }, { id: 3, date: '2026-11-01' }];
    expect(groupByDate(transactions)).toEqual({
      '2026-11-01': [transactions[0], transactions[2]],
      '2026-11-02': [transactions[1]],
    });
    expect(groupByDate(undefined)).toEqual({});
  });
});

describe('fechas locales', () => {
  afterEach(() => vi.useRealTimers());

  it('da la fecha y la fecha-hora local del dispositivo', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 28, 21, 52, 35));
    expect(getLocalDate()).toBe('2026-11-28');
    expect(getLocalDateTime()).toMatch(/^2026-11-28T21:52:35[+-]\d{2}:\d{2}$/);
  });

  it('cuenta los días hasta el vencimiento de este mes o del siguiente', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 28, 12));
    expect(getDaysUntil(28)).toBe(0);
    expect(getDaysUntil(30)).toBe(2);
    expect(getDaysUntil(5)).toBe(7);
    expect(getDaysUntil('5')).toBe(7);
  });

  it('un vencimiento el 29, 30 o 31 cae el último día en los meses cortos', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 10, 28, 12)); // noviembre tiene 30 días
    expect(getDaysUntil(31)).toBe(2);
    vi.setSystemTime(new Date(2026, 1, 10, 12)); // febrero 2026 tiene 28 días
    expect(getDaysUntil(30)).toBe(18);
    vi.setSystemTime(new Date(2026, 0, 31, 12)); // pasó el 30 de enero: el próximo es el 28 de febrero
    expect(getDaysUntil(30)).toBe(28);
  });

  it('formatea una fecha YYYY-MM-DD sin correrla al día anterior', () => {
    expect(formatDate('2026-11-05')).toBe('5 nov');
    expect(formatDate('2026-11-05', 'long')).toBe('5 de noviembre de 2026');
  });
});
