import { describe, it, expect, afterEach, vi } from 'vitest';
import { fmt, fmtInput, parseAmount } from './formatting';
import { getAccountName, getCategoryName, getTotalBalance, groupByDate } from './dataHelpers';
import { formatDate, getDaysUntil, getLocalDate, getLocalDateTime } from './dateHelpers';

describe('formato de guaraníes', () => {
  it('muestra miles con punto y sin decimales', () => {
    expect(fmt(1500000)).toBe('1.500.000');
    expect(fmt(undefined)).toBe('0');
  });

  it('el input deja solo dígitos y vuelve a número entero', () => {
    expect(fmtInput('1500000')).toBe('1.500.000');
    expect(fmtInput('abc')).toBe('');
    expect(fmtInput('')).toBe('');
    expect(parseAmount('1.500.000')).toBe(1500000);
    expect(parseAmount('')).toBe(0);
  });
});

describe('búsquedas sobre las listas', () => {
  const accounts = [{ id: 1, name: 'Banco', balance: 100 }, { id: 2, name: 'Efectivo' }];

  it('devuelve el nombre o vacío si no existe', () => {
    expect(getAccountName(accounts, 1)).toBe('Banco');
    expect(getAccountName(accounts, 99)).toBe('');
    expect(getCategoryName([{ id: 3, name: 'Comida' }], 3)).toBe('Comida');
    expect(getCategoryName(undefined, 3)).toBe('');
  });

  it('suma saldos tratando los vacíos como cero', () => {
    expect(getTotalBalance(accounts)).toBe(100);
    expect(getTotalBalance(undefined)).toBe(0);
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
  });

  it('formatea una fecha YYYY-MM-DD sin correrla al día anterior', () => {
    expect(formatDate('2026-11-05')).toBe('5 nov');
    expect(formatDate('2026-11-05', 'long')).toBe('5 de noviembre de 2026');
  });
});
