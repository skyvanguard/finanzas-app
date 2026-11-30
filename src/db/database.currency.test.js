// Cuentas en dólares: cada cuenta tiene una moneda fija y los montos se guardan
// en su unidad mínima (guaraníes o centavos). Nunca se convierte entre monedas.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDatabase } from '../test/freshDatabase';

let db;

const accountById = async (id) => (await db.getAccounts()).find((account) => account.id === id);

const createAccounts = async () => ({
  guaranies: await db.addAccount({ name: 'Caja', type: 'cash', balance: 1000000 }),
  dollars: await db.addAccount({ name: 'Ahorro USD', type: 'bank', balance: 50000, currency: 'USD' }),
  dollars2: await db.addAccount({ name: 'Billetera USD', type: 'digital', balance: 0, currency: 'USD' }),
});

beforeEach(async () => {
  vi.restoreAllMocks();
  db = await freshDatabase();
});

describe('cuentas', () => {
  it('se crean en guaraníes por defecto o en dólares', async () => {
    const { guaranies, dollars } = await createAccounts();
    expect((await accountById(guaranies)).currency).toBe('PYG');
    expect((await accountById(dollars)).currency).toBe('USD');
  });

  it('rechazan una moneda desconocida', async () => {
    await expect(db.addAccount({ name: 'X', type: 'bank', currency: 'EUR' })).rejects.toThrow('Moneda no soportada');
  });

  it('no cambian de moneda al editarse', async () => {
    const { dollars } = await createAccounts();
    await expect(db.updateAccount(dollars, { currency: 'PYG' })).rejects.toThrow('No se puede cambiar la moneda');
    await db.updateAccount(dollars, { name: 'Ahorro', currency: 'USD' });
    expect(await accountById(dollars)).toMatchObject({ name: 'Ahorro', currency: 'USD' });
  });
});

describe('movimientos', () => {
  it('guardan la moneda de su cuenta y mueven el saldo en esa moneda', async () => {
    const { dollars } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 1999, accountId: dollars, date: '2026-11-29', currency: 'PYG' });

    expect((await db.getTransactions())[0].currency).toBe('USD');
    expect((await accountById(dollars)).balance).toBe(48001);
  });

  it('no se pueden pasar a una cuenta de otra moneda al editarlos', async () => {
    const { guaranies, dollars, dollars2 } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 1000, accountId: dollars, date: '2026-11-29' });

    await expect(db.updateTransaction(id, { accountId: guaranies })).rejects.toThrow('misma moneda');
    await db.updateTransaction(id, { accountId: dollars2 });
    expect((await accountById(dollars)).balance).toBe(50000);
    expect((await accountById(dollars2)).balance).toBe(-1000);
  });

  it('los movimientos viejos sin moneda son guaraníes', async () => {
    const { guaranies } = await createAccounts();
    await db.importData(JSON.stringify({
      accounts: [{ id: guaranies, name: 'Caja', balance: 1000 }],
      transactions: [{ id: 1, type: 'expense', amount: 100, accountId: guaranies, date: '2026-11-01' }],
    }));

    await db.updateTransaction(1, { amount: 200 });
    expect((await accountById(guaranies)).balance).toBe(900);
  });
});

describe('transferencias', () => {
  it('entre cuentas de la misma moneda guardan esa moneda', async () => {
    const { dollars, dollars2 } = await createAccounts();
    await db.addTransfer({ amount: 2500, fromAccountId: dollars, toAccountId: dollars2, date: '2026-11-29' });

    expect((await db.getTransactions())[0].currency).toBe('USD');
    expect((await accountById(dollars)).balance).toBe(47500);
    expect((await accountById(dollars2)).balance).toBe(2500);
  });

  it('entre monedas distintas se rechazan sin tocar nada', async () => {
    const { guaranies, dollars } = await createAccounts();
    await expect(db.addTransfer({ amount: 100, fromAccountId: guaranies, toAccountId: dollars, date: '2026-11-29' }))
      .rejects.toThrow('misma moneda');
    expect(await db.getTransactions()).toEqual([]);
    expect((await accountById(guaranies)).balance).toBe(1000000);
  });
});

describe('préstamos', () => {
  it('tienen moneda y solo se pagan desde una cuenta de esa moneda', async () => {
    const { guaranies, dollars } = await createAccounts();
    const loanId = await db.addLoan({ name: 'Notebook', totalInstallments: 10, paidInstallments: 0, monthlyPayment: 12000, dueDay: 10, currency: 'USD' });

    await expect(db.payLoanInstallment(loanId, { accountId: guaranies, date: '2026-11-29' })).rejects.toThrow('misma moneda');
    await db.payLoanInstallment(loanId, { accountId: dollars, date: '2026-11-29' });

    expect((await db.getTransactions())[0]).toMatchObject({ amount: 12000, currency: 'USD' });
    expect((await accountById(dollars)).balance).toBe(38000);
    expect((await db.getLoans())[0].currency).toBe('USD');
  });

  it('sin moneda son en guaraníes', async () => {
    await db.addLoan({ name: 'Auto', totalInstallments: 2, paidInstallments: 0, monthlyPayment: 100, dueDay: 5 });
    expect((await db.getLoans())[0].currency).toBe('PYG');
  });
});

describe('totales del mes', () => {
  it('se separan por moneda y nunca se mezclan', async () => {
    const { guaranies, dollars } = await createAccounts();
    await db.addTransaction({ type: 'income', amount: 300000, accountId: guaranies, date: '2026-11-02' });
    await db.addTransaction({ type: 'expense', amount: 50000, accountId: guaranies, date: '2026-11-03' });
    await db.addTransaction({ type: 'expense', amount: 1999, accountId: dollars, date: '2026-11-04' });

    expect(await db.getMonthlyStats(2026, 11)).toEqual({
      transactionCount: 3,
      byCurrency: {
        PYG: { income: 300000, expenses: 50000, balance: 250000 },
        USD: { income: 0, expenses: 1999, balance: -1999 },
      },
    });
  });

  it('un mes sin movimientos en dólares solo muestra guaraníes', async () => {
    expect(await db.getMonthlyStats(2026, 11)).toEqual({
      transactionCount: 0,
      byCurrency: { PYG: { income: 0, expenses: 0, balance: 0 } },
    });
  });
});

describe('backups', () => {
  it('se exportan como versión 1.2.0 con la moneda de cada cuenta', async () => {
    await createAccounts();
    const exported = JSON.parse(await db.exportData());
    expect(exported.version).toBe('1.2.0');
    expect(exported.accounts.map((account) => account.currency)).toEqual(['PYG', 'USD', 'USD']);
  });

  it('un backup con una moneda desconocida se rechaza sin borrar nada', async () => {
    const { guaranies } = await createAccounts();
    const backup = { accounts: [{ id: 1, name: 'X', balance: 0, currency: 'EUR' }] };

    await expect(db.importData(JSON.stringify(backup))).rejects.toThrow('moneda');
    expect(await accountById(guaranies)).toBeDefined();
  });
});
