// Nombres de cuenta y subcuenta guardados en cada movimiento: se escriben al
// guardar, al borrar la cuenta o la subcuenta y, una sola vez, en los datos
// anteriores. Así el historial se sigue leyendo cuando la cuenta ya no existe.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDatabase } from '../test/freshDatabase';
import { FROM_SIDE, TO_SIDE, displayAccountName, displaySubaccountName } from '../domain/accountNames';

let db;

const NAMES_BACKFILLED = 'namesBackfilled';
const NAME_FIELDS = [
  'accountName', 'subaccountName', 'fromAccountName', 'fromSubaccountName', 'toAccountName', 'toSubaccountName',
];

const transactionById = async (id) => (await db.getTransactions()).find((transaction) => transaction.id === id);
const transactionsById = async () => (await db.getTransactions()).sort((a, b) => a.id - b.id);
const settingValue = async (key) => (await (await db.getDB()).get('settings', key))?.value;
// Todo lo guardado, sin la fecha de exportación (cambia en cada llamada).
const snapshot = async () => ({ ...JSON.parse(await db.exportData()), exportDate: null });

// Solo los nombres guardados en el movimiento (los que no tiene no aparecen).
const namesOf = async (id) => {
  const transaction = await transactionById(id);
  return Object.fromEntries(NAME_FIELDS.filter((field) => field in transaction).map((field) => [field, transaction[field]]));
};

// Banco con dos subcuentas (1 Ahorro, 2 Viaje) y Efectivo.
const createAccounts = async () => {
  const bank = await db.addAccount({ name: 'Banco', type: 'bank', balance: 1000 });
  await db.addSubaccount(bank, { name: 'Ahorro', allocated: 300 });
  await db.addSubaccount(bank, { name: 'Viaje', allocated: 200 });
  const cash = await db.addAccount({ name: 'Efectivo', type: 'cash', balance: 50 });
  return { bank, cash };
};

// Movimiento escrito directo en la base, como los de versiones anteriores de
// la app, que no guardaban nombres.
const addLegacyTransaction = async (record) => (await db.getDB()).add('transactions', record);

// Hace fallar la próxima operación `method` sobre el almacén `storeName`.
const failOn = (method, storeName) => {
  const original = IDBObjectStore.prototype[method];
  vi.spyOn(IDBObjectStore.prototype, method).mockImplementation(function failing(...args) {
    if (this.name === storeName) throw new DOMException('fallo inyectado', 'UnknownError');
    return original.apply(this, args);
  });
};

beforeEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  db = await freshDatabase();
});

describe('al guardar un movimiento', () => {
  it('un gasto guarda el nombre de su cuenta y de su subcuenta', async () => {
    const { bank, cash } = await createAccounts();
    const withSubaccount = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 2, date: '2026-11-01' });
    const plain = await db.addTransaction({ type: 'income', amount: 100, accountId: cash, date: '2026-11-01' });

    expect(await namesOf(withSubaccount)).toEqual({ accountName: 'Banco', subaccountName: 'Viaje' });
    expect(await namesOf(plain)).toEqual({ accountName: 'Efectivo' });
  });

  it('una transferencia guarda los nombres de origen y destino', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransfer({ amount: 100, fromAccountId: bank, fromSubaccountId: 1, toAccountId: cash, date: '2026-11-01' });
    const back = await db.addTransfer({ amount: 40, fromAccountId: cash, toAccountId: bank, toSubaccountId: 2, date: '2026-11-02' });

    expect(await namesOf(id)).toEqual({ fromAccountName: 'Banco', fromSubaccountName: 'Ahorro', toAccountName: 'Efectivo' });
    expect(await namesOf(back)).toEqual({ fromAccountName: 'Efectivo', toAccountName: 'Banco', toSubaccountName: 'Viaje' });
  });

  it('el pago de una cuota guarda el nombre de la cuenta con la que se pagó', async () => {
    const { bank } = await createAccounts();
    const loanId = await db.addLoan({ name: 'Auto', totalInstallments: 3, paidInstallments: 0, monthlyPayment: 100, dueDay: 5 });
    const id = await db.payLoanInstallment(loanId, { accountId: bank, subaccountId: 1, date: '2026-11-28' });

    expect(await namesOf(id)).toEqual({ accountName: 'Banco', subaccountName: 'Ahorro' });
  });

  it('guarda el nombre que la cuenta tiene en ese momento', async () => {
    const { bank } = await createAccounts();
    await db.updateAccount(bank, { name: 'Banco nuevo' });
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });

    expect(await namesOf(id)).toEqual({ accountName: 'Banco nuevo' });
  });
});

describe('al editar un movimiento', () => {
  it('pasarlo a otra cuenta guarda el nombre nuevo y quita el de la subcuenta', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });

    await db.updateTransaction(id, { accountId: cash, subaccountId: null });

    expect(await namesOf(id)).toEqual({ accountName: 'Efectivo' });
  });

  it('vuelve a leer el nombre actual de las cuentas que existen', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.updateAccount(bank, { name: 'Banco nuevo' });
    await db.updateSubaccount(bank, 1, { name: 'Reserva' });

    await db.updateTransaction(id, { amount: 80 });

    expect(await namesOf(id)).toEqual({ accountName: 'Banco nuevo', subaccountName: 'Reserva' });
  });

  it('convertirlo en transferencia deja solo los nombres de origen y destino', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 1, date: '2026-11-01' });

    await db.updateTransaction(id, {
      type: 'transfer', accountId: null, subaccountId: null, fromAccountId: bank, toAccountId: cash,
    });

    expect(await namesOf(id)).toEqual({ fromAccountName: 'Banco', toAccountName: 'Efectivo' });
  });

  it('un movimiento de una cuenta borrada conserva los nombres guardados', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, subaccountId: 2, date: '2026-11-01' });
    await db.deleteAccount(bank);

    await db.updateTransaction(id, { description: 'Corregido', amount: 70 });

    expect(await transactionById(id)).toMatchObject({ description: 'Corregido', amount: 70, accountId: bank, subaccountId: 2 });
    expect(await namesOf(id)).toEqual({ accountName: 'Banco', subaccountName: 'Viaje' });
  });

  it('una transferencia con una cuenta borrada conserva ese nombre y actualiza el otro', async () => {
    const { bank, cash } = await createAccounts();
    const id = await db.addTransfer({ amount: 100, fromAccountId: bank, fromSubaccountId: 1, toAccountId: cash, date: '2026-11-01' });
    await db.deleteAccount(bank);
    await db.updateAccount(cash, { name: 'Billetera' });

    await db.updateTransaction(id, { amount: 60 });

    expect(await namesOf(id)).toEqual({ fromAccountName: 'Banco', fromSubaccountName: 'Ahorro', toAccountName: 'Billetera' });
  });

  it('los nombres que mande quien edita no pisan los de la base', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });
    await db.deleteAccount(bank);

    await db.updateTransaction(id, { accountName: 'Inventado', subaccountName: 'Inventada' });

    expect(await namesOf(id)).toEqual({ accountName: 'Banco' });
  });
});

describe('al borrar una cuenta', () => {
  it('guarda su nombre actual y el de sus subcuentas en todos sus movimientos', async () => {
    const { bank, cash } = await createAccounts();
    const expense = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 2, date: '2026-11-01' });
    const transfer = await db.addTransfer({ amount: 5, fromAccountId: cash, toAccountId: bank, toSubaccountId: 1, date: '2026-11-02' });
    const legacy = await addLegacyTransaction({ type: 'income', amount: 3, accountId: bank, date: '2026-10-01' });
    const ofOtherAccount = await db.addTransaction({ type: 'income', amount: 7, accountId: cash, date: '2026-11-03' });
    await db.updateAccount(bank, { name: 'Banco nuevo' });
    await db.updateSubaccount(bank, 2, { name: 'Vacaciones' });
    const untouched = await transactionById(ofOtherAccount);

    await db.deleteAccount(bank);

    expect(await namesOf(expense)).toEqual({ accountName: 'Banco nuevo', subaccountName: 'Vacaciones' });
    expect(await namesOf(transfer)).toEqual({ fromAccountName: 'Efectivo', toAccountName: 'Banco nuevo', toSubaccountName: 'Ahorro' });
    expect(await namesOf(legacy)).toEqual({ accountName: 'Banco nuevo' });
    expect(await transactionById(ofOtherAccount)).toEqual(untouched);
    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['Efectivo']);
  });

  it('si el borrado falla, ni la cuenta ni sus movimientos cambian', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, date: '2026-11-01' });
    await db.updateAccount(bank, { name: 'Banco nuevo' });
    failOn('delete', 'accounts');

    await expect(db.deleteAccount(bank)).rejects.toThrow('fallo inyectado');
    vi.restoreAllMocks();

    expect(await namesOf(id)).toEqual({ accountName: 'Banco' });
    expect(await db.getAccounts()).toHaveLength(2);
  });

  it('el historial sigue mostrando el nombre de la cuenta borrada', async () => {
    const { bank, cash } = await createAccounts();
    const expenseId = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    const transferId = await db.addTransfer({ amount: 5, fromAccountId: bank, toAccountId: cash, date: '2026-11-02' });
    await db.deleteAccount(bank);

    const accounts = await db.getAccounts();
    const expense = await transactionById(expenseId);
    const transfer = await transactionById(transferId);

    expect(displayAccountName(expense, accounts)).toBe('Banco');
    expect(displaySubaccountName(expense, accounts)).toBe('Ahorro');
    expect(displayAccountName(transfer, accounts, FROM_SIDE)).toBe('Banco');
    expect(displayAccountName(transfer, accounts, TO_SIDE)).toBe('Efectivo');
  });
});

describe('al borrar una subcuenta', () => {
  it('guarda su nombre actual en los movimientos que la usan', async () => {
    const { bank, cash } = await createAccounts();
    const expense = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    const transfer = await db.addTransfer({ amount: 5, fromAccountId: cash, toAccountId: bank, toSubaccountId: 1, date: '2026-11-02' });
    const legacy = await addLegacyTransaction({ type: 'income', amount: 3, accountId: bank, subaccountId: 1, date: '2026-10-01' });
    const ofOtherSubaccount = await addLegacyTransaction({ type: 'income', amount: 3, accountId: bank, subaccountId: 2, date: '2026-10-02' });
    await db.updateSubaccount(bank, 1, { name: 'Reserva' });

    await db.deleteSubaccount(bank, 1);

    expect((await namesOf(expense)).subaccountName).toBe('Reserva');
    expect((await namesOf(transfer)).toSubaccountName).toBe('Reserva');
    expect((await namesOf(legacy)).subaccountName).toBe('Reserva');
    expect(await namesOf(ofOtherSubaccount)).toEqual({});
    const [account] = (await db.getAccounts()).filter((item) => item.id === bank);
    expect(account.subaccounts.map((sub) => sub.name)).toEqual(['Viaje']);
  });

  it('editar un movimiento de una subcuenta borrada conserva su nombre, y el historial lo muestra', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.deleteSubaccount(bank, 1);

    await db.updateTransaction(id, { amount: 20 });

    expect(await namesOf(id)).toEqual({ accountName: 'Banco', subaccountName: 'Ahorro' });
    expect(displaySubaccountName(await transactionById(id), await db.getAccounts())).toBe('Ahorro');
  });

  it('si el borrado falla, ni la subcuenta ni sus movimientos cambian', async () => {
    const { bank } = await createAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.updateSubaccount(bank, 1, { name: 'Reserva' });
    failOn('put', 'accounts');

    await expect(db.deleteSubaccount(bank, 1)).rejects.toThrow('fallo inyectado');
    vi.restoreAllMocks();

    expect((await namesOf(id)).subaccountName).toBe('Ahorro');
    const [account] = (await db.getAccounts()).filter((item) => item.id === bank);
    expect(account.subaccounts.map((sub) => sub.name)).toEqual(['Reserva', 'Viaje']);
  });
});

describe('al crear una cuenta', () => {
  // Base recién importada: el historial usa cuentas borradas (ids 2 y 7) y la
  // única cuenta que queda tiene un id menor.
  const importHistory = () =>
    db.importData(JSON.stringify({
      accounts: [{ id: 1, name: 'Banco', balance: 0 }],
      transactions: [
        { id: 1, type: 'expense', amount: 10, accountId: 2, accountName: 'Cerrada', date: '2026-10-01' },
        {
          id: 2, type: 'transfer', amount: 5, fromAccountId: 1, toAccountId: 7,
          fromAccountName: 'Banco', toAccountName: 'Otra cerrada', date: '2026-10-02',
        },
      ],
      settings: [{ key: NAMES_BACKFILLED, value: true }],
    }));

  it('no recibe el id de una cuenta borrada que todavía tiene movimientos', async () => {
    await importHistory();

    const created = await db.addAccount({ name: 'Nueva', type: 'cash' });
    const next = await db.addAccount({ name: 'Otra nueva', type: 'cash' });

    expect(created).toBe(8);
    expect(next).toBe(9);
    expect((await db.getAccounts()).map((account) => [account.id, account.name])).toEqual([
      [1, 'Banco'], [8, 'Nueva'], [9, 'Otra nueva'],
    ]);
  });

  it('por eso el historial de la cuenta borrada conserva su nombre', async () => {
    await importHistory();
    const created = await db.addAccount({ name: 'Nueva', type: 'cash' });
    const accounts = await db.getAccounts();

    expect(displayAccountName(await transactionById(1), accounts)).toBe('Cerrada');
    await db.updateTransaction(1, { amount: 20 });
    await db.deleteAccount(created);

    expect(await namesOf(1)).toEqual({ accountName: 'Cerrada' });
    expect(await namesOf(2)).toEqual({ fromAccountName: 'Banco', toAccountName: 'Otra cerrada' });
  });

  it('tampoco recibe el id de una cuenta borrada a la que apunta un préstamo', async () => {
    await db.importData(JSON.stringify({
      accounts: [{ id: 1, name: 'Banco', balance: 0 }],
      loans: [{ id: 1, name: 'Auto', totalInstallments: 3, paidInstallments: 0, monthlyPayment: 100, dueDay: 5, accountId: 4 }],
    }));

    expect(await db.addAccount({ name: 'Nueva', type: 'cash' })).toBe(5);
  });

  it('sin historial que lo impida, los ids siguen en orden', async () => {
    const { bank, cash } = await createAccounts();
    await db.deleteAccount(cash);

    expect([bank, cash]).toEqual([1, 2]);
    expect(await db.addAccount({ name: 'Nueva', type: 'cash' })).toBe(3);
  });
});

describe('datos anteriores a los nombres guardados', () => {
  it('completa los nombres que faltan de las cuentas que existen y marca que ya corrió', async () => {
    const { bank, cash } = await createAccounts();
    const expense = await addLegacyTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-10-01' });
    const transfer = await addLegacyTransaction({
      type: 'transfer', amount: 5, fromAccountId: cash, fromSubaccountId: null, toAccountId: bank, toSubaccountId: 2, date: '2026-10-02',
    });
    expect(await settingValue(NAMES_BACKFILLED)).toBeUndefined();

    await db.backfillAccountNames();

    expect(await namesOf(expense)).toEqual({ accountName: 'Banco', subaccountName: 'Ahorro' });
    expect(await namesOf(transfer)).toEqual({ fromAccountName: 'Efectivo', toAccountName: 'Banco', toSubaccountName: 'Viaje' });
    expect(await settingValue(NAMES_BACKFILLED)).toBe(true);
  });

  it('no toca los nombres ya guardados ni inventa los de cuentas borradas', async () => {
    const { bank } = await createAccounts();
    const closed = 98;
    const otherClosed = 99;
    await addLegacyTransaction({ type: 'expense', amount: 1, accountId: bank, accountName: 'Nombre anterior', date: '2026-10-01' });
    await addLegacyTransaction({ type: 'expense', amount: 2, accountId: closed, subaccountId: 4, accountName: 'Cerrada', date: '2026-10-02' });
    await addLegacyTransaction({ type: 'transfer', amount: 3, fromAccountId: closed, toAccountId: otherClosed, date: '2026-10-03' });
    const before = await transactionsById();

    await db.backfillAccountNames();

    expect(await transactionsById()).toEqual(before);
  });

  it('correrlo dos veces da el mismo resultado', async () => {
    const { bank } = await createAccounts();
    await addLegacyTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-10-01' });

    // Dos arranques a la vez (p. ej. StrictMode) y después uno más.
    await Promise.all([db.backfillAccountNames(), db.backfillAccountNames()]);
    const afterFirst = await snapshot();
    await db.backfillAccountNames();

    expect(await snapshot()).toEqual(afterFirst);
    expect(afterFirst.transactions[0]).toMatchObject({ accountName: 'Banco', subaccountName: 'Ahorro' });
  });

  it('corre una sola vez: con la marca puesta no vuelve a escribir movimientos', async () => {
    const { bank } = await createAccounts();
    await db.backfillAccountNames();
    const later = await addLegacyTransaction({ type: 'expense', amount: 10, accountId: bank, date: '2026-10-01' });

    await db.backfillAccountNames();

    expect(await namesOf(later)).toEqual({});
  });

  it('si falla a mitad, no queda nada escrito ni la marca puesta', async () => {
    const { bank } = await createAccounts();
    const id = await addLegacyTransaction({ type: 'expense', amount: 10, accountId: bank, date: '2026-10-01' });
    failOn('put', 'settings');

    await expect(db.backfillAccountNames()).rejects.toThrow('fallo inyectado');
    vi.restoreAllMocks();

    expect(await namesOf(id)).toEqual({});
    expect(await settingValue(NAMES_BACKFILLED)).toBeUndefined();
    // El próximo arranque lo reintenta y lo completa.
    await db.backfillAccountNames();
    expect(await namesOf(id)).toEqual({ accountName: 'Banco' });
  });

  it('una base recién sembrada queda marcada sin cambiar nada', async () => {
    await db.seedInitialData(await db.initDB());
    const accounts = await db.getAccounts();

    await db.backfillAccountNames();

    expect(await db.getAccounts()).toEqual(accounts);
    expect(await settingValue(NAMES_BACKFILLED)).toBe(true);
  });
});

describe('importar un backup', () => {
  const closed = 7;

  it('que ya trae los nombres y la marca: los movimientos se guardan tal cual', async () => {
    const backup = {
      accounts: [{ id: 1, name: 'Banco', balance: 0, subaccounts: [{ id: 1, name: 'Ahorro', allocated: 0 }] }],
      transactions: [
        {
          id: 1, type: 'expense', amount: 10, accountId: closed, subaccountId: 2,
          accountName: 'Cerrada', subaccountName: 'Fondo', date: '2026-10-01',
        },
        {
          id: 2, type: 'transfer', amount: 5, accountId: null, fromAccountId: closed, fromSubaccountId: null,
          toAccountId: 1, toSubaccountId: 1, accountName: null, fromAccountName: 'Cerrada', fromSubaccountName: null,
          toAccountName: 'Nombre anterior', toSubaccountName: 'Ahorro', date: '2026-10-02',
        },
        // Sin nombre y con la marca puesta: se respeta, no se completa.
        { id: 3, type: 'income', amount: 1, accountId: 1, date: '2026-10-03' },
      ],
      settings: [{ key: NAMES_BACKFILLED, value: true }],
    };

    await db.importData(JSON.stringify(backup));
    await db.backfillAccountNames();

    expect(await transactionsById()).toEqual(backup.transactions);
    expect(await namesOf(3)).toEqual({});
    expect(await settingValue(NAMES_BACKFILLED)).toBe(true);
  });

  it('sin la marca: completa los nombres de las cuentas que existen y conserva los guardados', async () => {
    // La base actual ya corrió su carga única; el backup la reemplaza y no trae la marca.
    await db.backfillAccountNames();
    const backup = {
      accounts: [{ id: 1, name: 'Banco', balance: 0, subaccounts: [{ id: 1, name: 'Ahorro', allocated: 0 }] }],
      transactions: [
        { id: 1, type: 'expense', amount: 10, accountId: 1, subaccountId: 1, date: '2026-10-01' },
        { id: 2, type: 'expense', amount: 10, accountId: closed, accountName: 'Cerrada', date: '2026-10-02' },
        { id: 3, type: 'expense', amount: 10, accountId: 1, accountName: 'Nombre anterior', date: '2026-10-03' },
      ],
      settings: [{ key: 'theme', value: { primary: '#000000' } }],
    };

    await db.importData(JSON.stringify(backup));

    expect(await namesOf(1)).toEqual({ accountName: 'Banco', subaccountName: 'Ahorro' });
    expect(await transactionById(2)).toEqual(backup.transactions[1]);
    expect(await transactionById(3)).toEqual(backup.transactions[2]);
    expect(await settingValue(NAMES_BACKFILLED)).toBe(true);
    expect(await settingValue('theme')).toEqual({ primary: '#000000' });
  });

  it('si falla al completar los nombres, los datos anteriores quedan intactos', async () => {
    const { bank } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });
    const before = await snapshot();
    // Importar agrega los registros con `add`; solo completar nombres usa `put` en movimientos.
    failOn('put', 'transactions');

    await expect(db.importData(JSON.stringify({
      accounts: [{ id: 1, name: 'Importada', balance: 0 }],
      transactions: [{ id: 1, type: 'expense', amount: 10, accountId: 1, date: '2026-10-01' }],
    }))).rejects.toThrow('fallo inyectado');
    vi.restoreAllMocks();

    expect(await snapshot()).toEqual(before);
  });

  it('lo exportado lleva los nombres y la marca, y vuelve a importarse igual', async () => {
    const { bank, cash } = await createAccounts();
    await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.addTransfer({ amount: 5, fromAccountId: bank, toAccountId: cash, date: '2026-11-02' });
    await db.deleteAccount(bank);
    await db.backfillAccountNames();
    const exported = JSON.parse(await db.exportData());

    const other = await freshDatabase();
    await other.importData(JSON.stringify(exported));

    expect(exported.settings).toContainEqual({ key: NAMES_BACKFILLED, value: true });
    expect(exported.transactions.map((transaction) => transaction.accountName ?? transaction.fromAccountName)).toEqual(['Banco', 'Banco']);
    expect((await other.getTransactions()).sort((a, b) => a.id - b.id)).toEqual(exported.transactions);
  });
});
