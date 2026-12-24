import { describe, it, expect } from 'vitest';
import { allocationOf } from './allocation';

const account = (balance, ...allocated) => ({ balance, subaccounts: allocated.map((amount, index) => ({ id: index + 1, allocated: amount })) });

describe('reparto en subdivisiones', () => {
  it('lo que no está en ninguna subdivisión queda sin asignar', () => {
    expect(allocationOf(account(100000, 30000, 50000))).toEqual({ totalAllocated: 80000, unallocated: 20000, overAllocated: 0 });
  });

  it('todo asignado: nada de más ni de menos', () => {
    expect(allocationOf(account(80000, 30000, 50000))).toEqual({ totalAllocated: 80000, unallocated: 0, overAllocated: 0 });
  });

  it('un gasto sin subdivisión puede dejar más asignado que saldo', () => {
    // Saldo 100.000 con 80.000 asignados; un gasto general de 50.000 deja 50.000.
    expect(allocationOf(account(50000, 30000, 50000))).toEqual({ totalAllocated: 80000, unallocated: -30000, overAllocated: 30000 });
  });

  it('con saldo negativo todo lo asignado está de más', () => {
    expect(allocationOf(account(-10000, 5000)).overAllocated).toBe(15000);
  });

  it('una cuenta sin subdivisiones no tiene nada asignado', () => {
    expect(allocationOf({ balance: 5000 })).toEqual({ totalAllocated: 0, unallocated: 5000, overAllocated: 0 });
    expect(allocationOf(undefined)).toEqual({ totalAllocated: 0, unallocated: 0, overAllocated: 0 });
  });

  it('un monto que no es un número cuenta como cero', () => {
    expect(allocationOf(account(1000, 'abc', null, 400)).totalAllocated).toBe(400);
  });
});
