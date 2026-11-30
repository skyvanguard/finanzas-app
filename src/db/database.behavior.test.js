// Comportamiento actual que hay que conservar: saldos de cuentas y subcuentas,
// transferencias, edición, borrado, exportar/importar y siembra inicial.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDatabase, backupResponse } from '../test/freshDatabase';

let db;

const accountById = async (id) => (await db.getAccounts()).find((account) => account.id === id);

// Cuenta con dos subcuentas (ids 1 y 2) y una cuenta simple.
const createAccounts = async () => {
  const bank = await db.addAccount({ name: 'Banco', type: 'bank', balance: 1000 });
  await db.addSubaccount(bank, { name: 'Ahorro', allocated: 300 });
  await db.addSubaccount(bank, { name: 'Viaje', allocated: 200 });
  const cash = await db.addAccount({ name: 'Efectivo', type: 'cash', balance: 50 });
  return { bank, cash };
};

beforeEach(async () => {
  vi.unstubAllGlobals();
  db = await freshDatabase();
});

describe('ingresos y gastos', () => {
  it('un gasto resta de la cuenta y de su subcuenta', async () => {
    const { bank } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });

    const account = await accountById(bank);
    expect(account.balance).toBe(900);
    expect(account.subaccounts.map((sub) => sub.allocated)).toEqual([200, 200]);
  });

  it('un ingreso suma a la cuenta sin tocar subcuentas si no se eligió ninguna', async () => {
    const { bank } = await createAccounts();
    await db.addTransaction({ type: 'income', amount: 250, accountId: bank, date: '2026-11-01' });

    const account = await accountById(bank);
    expect(account.balance).toBe(1250);
    expect(account.subaccounts.map((sub) => sub.allocated)).toEqual([300, 200]);
  });

  it('borrar un gasto devuelve el monto a la cuenta y a la subcuenta', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 2, date: '2026-11-01' });
    await db.deleteTransaction(id);

    const account = await accountById(bank);
    expect(account.balance).toBe(1000);
    expect(account.subaccounts.map((sub) => sub.allocated)).toEqual([300, 200]);
    expect(await db.getTransactions()).toEqual([]);
  });

  it('editar un gasto y cambiarlo de cuenta mueve el efecto a la cuenta nueva', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.updateTransaction(id, { accountId: cash, subaccountId: null, amount: 30 });

    expect((await accountById(bank)).balance).toBe(1000);
    expect((await accountById(bank)).subaccounts[0].allocated).toBe(300);
    expect((await accountById(cash)).balance).toBe(20);
  });
});

describe('listado de movimientos', () => {
  it('filtra por fechas, cuenta, categoría y tipo, del más reciente al más antiguo', async () => {
    const { bank, cash } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 1, accountId: bank, categoryId: 5, date: '2026-10-31' });
    await db.addTransaction({ type: 'income', amount: 2, accountId: cash, categoryId: 6, date: '2026-11-02' });
    await db.addTransaction({ type: 'expense', amount: 3, accountId: bank, categoryId: 5, date: '2026-11-15' });
    const amounts = async (filters) => (await db.getTransactions(filters)).map((tx) => tx.amount);

    expect(await amounts({})).toEqual([3, 2, 1]);
    expect(await amounts({ startDate: '2026-11-01', endDate: '2026-11-31' })).toEqual([3, 2]);
    expect(await amounts({ accountId: bank })).toEqual([3, 1]);
    expect(await amounts({ categoryId: 6 })).toEqual([2]);
    expect(await amounts({ type: 'expense' })).toEqual([3, 1]);
  });

  it('desempata los movimientos del mismo día por hora de carga', async () => {
    const { bank } = await createAccounts();
    // Solo se falsea Date: IndexedDB en memoria necesita los timers reales.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 10, 1, 9));
      await db.addTransaction({ type: 'expense', amount: 1, accountId: bank, date: '2026-11-01' });
      vi.setSystemTime(new Date(2026, 10, 1, 18));
      await db.addTransaction({ type: 'expense', amount: 2, accountId: bank, date: '2026-11-01' });
    } finally {
      vi.useRealTimers();
    }

    expect((await db.getTransactions()).map((tx) => tx.amount)).toEqual([2, 1]);
  });

  it('los totales del mes convierten montos de texto a número', async () => {
    const { bank } = await createAccounts();
    await db.addTransaction({ type: 'income', amount: '100', accountId: bank, date: '2026-11-02' });
    await db.addTransaction({ type: 'income', amount: 50, accountId: bank, date: '2026-11-03' });
    await db.addTransaction({ type: 'expense', amount: '30', accountId: bank, date: '2026-11-04' });
    await db.addTransaction({ type: 'expense', amount: 999, accountId: bank, date: '2026-10-30' });

    expect(await db.getMonthlyStats(2026, 11)).toEqual({
      transactionCount: 3,
      byCurrency: { PYG: { income: 150, expenses: 30, balance: 120 } },
    });
  });
});

describe('subcuentas', () => {
  it('editar una subcuenta cambia solo esa', async () => {
    const { bank } = await createAccounts();
    const updated = await db.updateSubaccount(bank, 2, { name: 'Vacaciones' });

    expect(updated).toMatchObject({ id: 2, name: 'Vacaciones', allocated: 200 });
    expect((await accountById(bank)).subaccounts.map((sub) => sub.name)).toEqual(['Ahorro', 'Vacaciones']);
    expect(await db.updateSubaccount(bank, 99, { name: 'X' })).toBeNull();
  });
});

describe('transferencias', () => {
  it('mueven el monto entre cuentas y subcuentas', async () => {
    const { bank, cash } = await createAccounts();
    await db.addTransfer({ amount: 100, fromAccountId: bank, fromSubaccountId: 1, toAccountId: cash, date: '2026-11-01' });

    const from = await accountById(bank);
    expect(from.balance).toBe(900);
    expect(from.subaccounts[0].allocated).toBe(200);
    expect((await accountById(cash)).balance).toBe(150);
    expect((await db.getTransactions())[0].description).toBe('Transferencia a Efectivo');
  });

  it('borrar una transferencia la revierte en ambas cuentas', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransfer({ amount: 100, fromAccountId: cash, toAccountId: bank, toSubaccountId: 2, date: '2026-11-01' });
    await db.deleteTransaction(id);

    expect((await accountById(cash)).balance).toBe(50);
    expect((await accountById(bank)).balance).toBe(1000);
    expect((await accountById(bank)).subaccounts[1].allocated).toBe(200);
  });

  it('rechazan origen y destino iguales y cuentas inexistentes', async () => {
    const { bank } = await createAccounts();
    await expect(db.addTransfer({ amount: 1, fromAccountId: bank, toAccountId: bank })).rejects.toThrow('Las cuentas deben ser diferentes');
    await expect(db.addTransfer({ amount: 1, fromAccountId: bank, toAccountId: 999 })).rejects.toThrow('Cuenta no encontrada');
    expect(await db.getTransactions()).toEqual([]);
  });
});

describe('préstamos', () => {
  it('se pagan cuotas hasta completar el total', async () => {
    const { bank } = await createAccounts();
    const loanId = await db.addLoan({ name: 'Auto', totalInstallments: 2, paidInstallments: 1, monthlyPayment: 100, dueDay: 5 });
    await db.payLoanInstallment(loanId, { accountId: bank, date: '2026-11-28' });

    expect((await db.getLoans())[0].paidInstallments).toBe(2);
    await expect(db.payLoanInstallment(loanId, { accountId: bank, date: '2026-11-28' })).rejects.toThrow('El préstamo ya está pagado');
  });
});

describe('exportar e importar', () => {
  it('importar lo exportado reproduce los mismos datos', async () => {
    const { bank } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    const exported = JSON.parse(await db.exportData());

    const other = await freshDatabase();
    await other.importData(JSON.stringify(exported));

    expect(await other.getAccounts()).toEqual(exported.accounts);
    expect(await other.getTransactions()).toEqual(exported.transactions);
    expect(exported.version).toBe('1.2.0');
  });
});

describe('siembra inicial', () => {
  it('carga /backup-data.json cuando existe', async () => {
    vi.stubGlobal('fetch', async () => backupResponse({ accounts: [{ id: 7, name: 'Del backup', balance: 5 }] }));
    await db.seedInitialData(await db.initDB());

    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['Del backup']);
    expect(await db.getCategories()).toEqual([]);
  });

  it('sin backup crea la cuenta Efectivo y las 14 categorías por defecto', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('sin red'); });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await db.seedInitialData(await db.initDB());

    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['Efectivo']);
    expect(await db.getCategories()).toHaveLength(14);
  });

  it('no vuelve a sembrar si ya se inicializó', async () => {
    vi.stubGlobal('fetch', async () => backupResponse({ accounts: [{ id: 1, name: 'Única' }] }));
    const connection = await db.initDB();
    await db.seedInitialData(connection);
    await db.seedInitialData(connection);

    expect(await db.getAccounts()).toHaveLength(1);
  });
});
