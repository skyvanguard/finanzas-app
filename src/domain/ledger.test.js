import { describe, it, expect } from 'vitest';
import { applyTransaction, accountIdsOf, minNewAccountId, nextSubaccountId, APPLY, REVERT } from './ledger';
import { parseBackup } from './backup';

const bank = { id: 1, balance: 1000, subaccounts: [{ id: 1, allocated: 300 }, { id: 2, allocated: 200 }] };
const cash = { id: 2, balance: '50' };
const accounts = new Map([[1, bank], [2, cash]]);

describe('applyTransaction', () => {
  it('un gasto resta del saldo y de la subcuenta elegida', () => {
    const result = applyTransaction(accounts, { type: 'expense', amount: 100, accountId: 1, subaccountId: 2 });
    expect(result.get(1).balance).toBe(900);
    expect(result.get(1).subaccounts.map((sub) => sub.allocated)).toEqual([300, 100]);
  });

  it('revertir deja todo como estaba y no muta las cuentas originales', () => {
    const income = { type: 'income', amount: '250', accountId: 1, subaccountId: 1 };
    const applied = applyTransaction(accounts, income, APPLY);
    const reverted = applyTransaction(applied, income, REVERT);

    expect(applied.get(1).balance).toBe(1250);
    expect(reverted.get(1)).toEqual(bank);
    expect(bank.balance).toBe(1000);
  });

  it('una transferencia mueve el monto y convierte saldos de texto a número', () => {
    const transfer = { type: 'transfer', amount: 30, fromAccountId: 1, fromSubaccountId: 1, toAccountId: 2 };
    const result = applyTransaction(accounts, transfer);
    expect(result.get(1).balance).toBe(970);
    expect(result.get(1).subaccounts[0].allocated).toBe(270);
    expect(result.get(2).balance).toBe(80);
  });

  it('una transferencia entre subcuentas de la misma cuenta no cambia el saldo total', () => {
    const transfer = { type: 'transfer', amount: 50, fromAccountId: 1, fromSubaccountId: 1, toAccountId: 1, toSubaccountId: 2 };
    const result = applyTransaction(accounts, transfer);
    expect(result.get(1).balance).toBe(1000);
    expect(result.get(1).subaccounts.map((sub) => sub.allocated)).toEqual([250, 250]);
  });

  it('ignora cuentas que no están cargadas', () => {
    const result = applyTransaction(accounts, { type: 'expense', amount: 10, accountId: 99 });
    expect([...result.values()]).toEqual([bank, cash]);
  });
});

describe('accountIdsOf', () => {
  it('lista cada cuenta una sola vez', () => {
    expect(accountIdsOf({ type: 'transfer', fromAccountId: 3, toAccountId: 3 })).toEqual([3]);
    expect(accountIdsOf({ type: 'expense', accountId: 4 })).toEqual([4]);
  });
});

describe('nextSubaccountId', () => {
  it('empieza en 1 y sigue al mayor id vivo', () => {
    expect(nextSubaccountId({ id: 1 }, [])).toBe(1);
    expect(nextSubaccountId(bank, [])).toBe(3);
  });

  it('salta los ids que todavía usan movimientos de esa cuenta', () => {
    const transactions = [
      { type: 'expense', accountId: 1, subaccountId: 7 },
      { type: 'transfer', fromAccountId: 2, fromSubaccountId: 9, toAccountId: 1, toSubaccountId: 5 },
    ];
    expect(nextSubaccountId(bank, transactions)).toBe(8);
  });
});

describe('minNewAccountId', () => {
  it('sin movimientos ni préstamos cualquier id sirve', () => {
    expect(minNewAccountId([], [])).toBe(1);
  });

  it('queda por encima de toda cuenta que todavía usen movimientos o préstamos', () => {
    const transactions = [
      { type: 'expense', accountId: 4 },
      { type: 'transfer', fromAccountId: 2, toAccountId: 9 },
      { type: 'income', accountId: null },
    ];

    expect(minNewAccountId(transactions, [])).toBe(10);
    expect(minNewAccountId(transactions, [{ accountId: 12 }, { accountId: undefined }])).toBe(13);
  });
});

describe('parseBackup', () => {
  it('completa las listas que faltan', () => {
    expect(parseBackup({ accounts: [{ id: 1 }] })).toEqual({
      accounts: [{ id: 1 }], categories: [], transactions: [], loans: [], incomes: [], monthlyPayments: [], settings: [],
      hasMonthlyPayments: false,
    });
  });

  it('rechaza formas inválidas con un mensaje claro', () => {
    expect(() => parseBackup(null)).toThrow('no es un objeto JSON');
    expect(() => parseBackup([])).toThrow('no es un objeto JSON');
    expect(() => parseBackup({ transactions: {} })).toThrow('"transactions" no es una lista');
    expect(() => parseBackup({ loans: [1] })).toThrow('registros inválidos en "loans"');
    expect(() => parseBackup({ accounts: [], settings: [{ value: true }] })).toThrow('ajustes sin "key"');
    expect(() => parseBackup({ settings: [] })).toThrow('no tiene datos');
  });

  it('rechaza movimientos cuya moneda no coincide con la de su cuenta', () => {
    const accounts = [{ id: 1, currency: 'USD' }, { id: 2 }];
    expect(() => parseBackup({ accounts, transactions: [{ id: 1, accountId: 1, currency: 'PYG' }] })).toThrow('moneda');
    expect(() => parseBackup({ accounts, transactions: [{ id: 2, accountId: 1 }] })).toThrow('moneda');
    expect(() => parseBackup({
      accounts, transactions: [{ id: 3, type: 'transfer', fromAccountId: 2, toAccountId: 1, currency: 'PYG' }],
    })).toThrow('moneda');
    // Coherentes, o con cuentas que ya no están en el backup (historial): se aceptan.
    expect(() => parseBackup({
      accounts,
      transactions: [
        { id: 4, accountId: 1, currency: 'USD' },
        { id: 5, accountId: 2 },
        { id: 6, accountId: 99, currency: 'USD' },
      ],
    })).not.toThrow();
  });
});
