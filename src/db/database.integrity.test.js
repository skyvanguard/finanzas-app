// Integridad de los datos: ninguna operación deja saldos o datos a medias,
// y restaurar o importar nunca borra lo que hay si el origen no sirve.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { freshDatabase, backupResponse } from '../test/freshDatabase';

let db;

const accountById = async (id) => (await db.getAccounts()).find((account) => account.id === id);

const createTwoAccounts = async () => {
  const bank = await db.addAccount({ name: 'Banco', type: 'bank', balance: 1000 });
  const cash = await db.addAccount({ name: 'Efectivo', type: 'cash', balance: 0 });
  return { bank, cash };
};

beforeEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  db = await freshDatabase();
});

describe('operaciones atómicas', () => {
  it('un gasto sin cuenta válida no se guarda a medias', async () => {
    await createTwoAccounts();

    await expect(db.addTransaction({ type: 'expense', amount: 100, date: '2026-11-01' })).rejects.toThrow();
    expect(await db.getTransactions()).toEqual([]);
  });

  it('editar una transferencia para que origen y destino sean la misma cuenta no descuadra el saldo', async () => {
    const { bank, cash } = await createTwoAccounts();
    const id = await db.addTransfer({ amount: 100, fromAccountId: bank, toAccountId: cash, date: '2026-11-01' });

    await db.updateTransaction(id, { toAccountId: bank });

    expect((await accountById(bank)).balance).toBe(1000);
    expect((await accountById(cash)).balance).toBe(0);
  });

  it('un gasto en una cuenta que ya no existe se rechaza sin guardar nada', async () => {
    await createTwoAccounts();

    await expect(db.addTransaction({ type: 'expense', amount: 100, accountId: 999, date: '2026-11-01' }))
      .rejects.toThrow('Cuenta no encontrada');
    expect(await db.getTransactions()).toEqual([]);
  });

  it('se puede editar y borrar un movimiento viejo cuya cuenta ya se borró', async () => {
    const { bank } = await createTwoAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });
    await db.deleteAccount(bank);

    await db.updateTransaction(id, { description: 'Corregido' });
    expect((await db.getTransactions())[0].description).toBe('Corregido');
    await db.deleteTransaction(id);
    expect(await db.getTransactions()).toEqual([]);
  });

  it('si una escritura falla después de otras, se deshace todo', async () => {
    const { bank } = await createTwoAccounts();
    const loanId = await db.addLoan({ name: 'Auto', totalInstallments: 3, paidInstallments: 0, monthlyPayment: 100, dueDay: 5 });
    const originalPut = IDBObjectStore.prototype.put;
    // El gasto y el saldo ya se escribieron cuando falla la cuota del préstamo.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function put(...args) {
      if (this.name === 'loans') throw new DOMException('fallo inyectado', 'UnknownError');
      return originalPut.apply(this, args);
    });

    await expect(db.payLoanInstallment(loanId, { accountId: bank, date: '2026-11-28' })).rejects.toThrow('fallo inyectado');
    vi.restoreAllMocks();

    expect(await db.getTransactions()).toEqual([]);
    expect((await accountById(bank)).balance).toBe(1000);
    expect((await db.getLoans())[0].paidInstallments).toBe(0);
  });

  it('editar una subcuenta mientras se guarda un gasto no pisa el saldo', async () => {
    const { bank } = await createTwoAccounts();
    await db.addSubaccount(bank, { name: 'Ahorro', allocated: 100 });

    await Promise.all([
      db.updateSubaccount(bank, 1, { name: 'Ahorro viaje' }),
      db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' }),
      db.updateAccount(bank, { color: '#123456' }),
    ]);

    const account = await accountById(bank);
    expect(account.balance).toBe(900);
    expect(account.subaccounts[0].name).toBe('Ahorro viaje');
    expect(account.color).toBe('#123456');
  });

  it('editar un movimiento hacia una cuenta que no existe se rechaza sin tocar nada', async () => {
    const { bank } = await createTwoAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });

    await expect(db.updateTransaction(id, { accountId: 999 })).rejects.toThrow('Cuenta no encontrada');
    await expect(db.updateTransaction(id, { accountId: Number.NaN })).rejects.toThrow('Cuenta no encontrada');
    expect((await accountById(bank)).balance).toBe(900);
    expect((await db.getTransactions())[0].accountId).toBe(bank);
  });

  it('editar no puede cambiar el id del movimiento', async () => {
    const { bank } = await createTwoAccounts();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });

    await db.updateTransaction(id, { id: id + 50, amount: 40 });

    const transactions = await db.getTransactions();
    expect(transactions).toHaveLength(1);
    expect(transactions[0]).toMatchObject({ id, amount: 40 });
  });

  it('la conexión se abre una sola vez aunque se pida en paralelo', async () => {
    const [first, second] = await Promise.all([db.initDB(), db.initDB()]);
    expect(first).toBe(second);
  });
});

describe('pago de cuotas', () => {
  const createLoan = async (accountId, paidInstallments = 0) =>
    db.addLoan({ name: 'Auto', totalInstallments: 3, paidInstallments, monthlyPayment: 100, dueDay: 5, accountId });

  const payment = (accountId, subaccountId = null) => ({ accountId, subaccountId, date: '2026-11-28' });

  it('registra el gasto, descuenta la cuenta elegida y suma la cuota en una sola operación', async () => {
    const { bank } = await createTwoAccounts();
    await db.addSubaccount(bank, { name: 'Cuotas', allocated: 300 });
    const loanId = await createLoan(bank);

    await db.payLoanInstallment(loanId, payment(bank, 1));

    const [transaction] = await db.getTransactions();
    expect(transaction).toMatchObject({
      type: 'expense', amount: 100, accountId: bank, subaccountId: 1, categoryId: null,
      description: 'Cuota 1/3 - Auto', date: '2026-11-28',
    });
    const account = await accountById(bank);
    expect(account.balance).toBe(900);
    expect(account.subaccounts[0].allocated).toBe(200);
    expect((await db.getLoans())[0].paidInstallments).toBe(1);
  });

  it('no cobra una cuota de más si el préstamo ya está pagado', async () => {
    const { bank } = await createTwoAccounts();
    const loanId = await createLoan(bank, 3);

    await expect(db.payLoanInstallment(loanId, payment(bank))).rejects.toThrow();
    expect(await db.getTransactions()).toEqual([]);
    expect((await accountById(bank)).balance).toBe(1000);
  });

  it('si la cuenta elegida ya no existe no registra nada', async () => {
    const { bank } = await createTwoAccounts();
    const loanId = await createLoan(bank);
    const deletedAccount = 999;

    await expect(db.payLoanInstallment(loanId, payment(deletedAccount))).rejects.toThrow('Cuenta no encontrada');
    expect(await db.getTransactions()).toEqual([]);
    expect((await db.getLoans())[0].paidInstallments).toBe(0);
  });
});

describe('subcuentas', () => {
  it('una subcuenta nueva no reutiliza el id de una borrada que todavía tiene movimientos', async () => {
    const { bank } = await createTwoAccounts();
    await db.addSubaccount(bank, { name: 'Vieja', allocated: 100 });
    await db.addTransaction({ type: 'expense', amount: 10, accountId: bank, subaccountId: 1, date: '2026-11-01' });
    await db.deleteSubaccount(bank, 1);

    const newId = await db.addSubaccount(bank, { name: 'Nueva', allocated: 50 });

    expect(newId).not.toBe(1);
  });
});

describe('importar', () => {
  const existingData = async () => {
    const { bank } = await createTwoAccounts();
    await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: '2026-11-01' });
    return { accounts: await db.getAccounts(), transactions: await db.getTransactions() };
  };

  it('un archivo con forma inválida no borra los datos actuales', async () => {
    const before = await existingData();

    await expect(db.importData(JSON.stringify({ accounts: 'no es una lista' }))).rejects.toThrow();
    expect(await db.getAccounts()).toEqual(before.accounts);
    expect(await db.getTransactions()).toEqual(before.transactions);
  });

  it('un JSON que no es un backup (sin ninguna lista de datos) no borra nada', async () => {
    const before = await existingData();

    await expect(db.importData(JSON.stringify({}))).rejects.toThrow('no tiene datos');
    await expect(db.importData(JSON.stringify({ name: 'otra app' }))).rejects.toThrow('no tiene datos');
    expect(await db.getAccounts()).toEqual(before.accounts);
  });

  it('un archivo que falla a mitad de la carga no deja datos a medias', async () => {
    const before = await existingData();
    const duplicated = { accounts: [{ id: 1, name: 'A' }, { id: 1, name: 'B' }], transactions: [] };

    await expect(db.importData(JSON.stringify(duplicated))).rejects.toThrow();
    expect(await db.getAccounts()).toEqual(before.accounts);
    expect(await db.getTransactions()).toEqual(before.transactions);
  });

  it('un backup sin ajustes no hace que la app vuelva a sembrar datos al reiniciar', async () => {
    await db.importData(JSON.stringify({ accounts: [{ id: 1, name: 'Importada', balance: 0 }] }));

    vi.stubGlobal('fetch', async () => { throw new TypeError('sin red'); });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await db.seedInitialData(await db.initDB());

    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['Importada']);
  });
});

describe('recargar desde /backup-data.json', () => {
  it('si el backup no se puede descargar no borra nada', async () => {
    const { bank } = await createTwoAccounts();
    vi.stubGlobal('fetch', async () => { throw new TypeError('sin red'); });

    await expect(db.reloadFromBackup()).rejects.toThrow();
    expect((await accountById(bank)).balance).toBe(1000);
  });

  it('reemplaza los datos pero conserva el tema y el fondo de pantalla', async () => {
    await createTwoAccounts();
    await db.saveTheme({ primary: '#123456', income: '#000001', expense: '#000002', transfer: '#000003' });
    await db.saveWallpaper({ image: 'data:image/png;base64,AAA', brightness: 80 });
    vi.stubGlobal('fetch', async () => backupResponse({ accounts: [{ id: 9, name: 'Del backup', balance: 1 }] }));

    await db.reloadFromBackup();

    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['Del backup']);
    expect((await db.getTheme()).primary).toBe('#123456');
    expect((await db.getWallpaper()).brightness).toBe(80);
  });
});

describe('siembra inicial', () => {
  it('si el backup existe pero falla al guardarse, no deja nada a medias ni siembra los datos por defecto', async () => {
    const broken = { accounts: [{ id: 1, name: 'A' }, { id: 1, name: 'B' }] };
    vi.stubGlobal('fetch', async () => backupResponse(broken));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const connection = await db.initDB();

    await expect(db.seedInitialData(connection)).rejects.toThrow();
    expect(await db.getAccounts()).toEqual([]);

    // Sin marcar como inicializada: el próximo arranque vuelve a intentar.
    vi.stubGlobal('fetch', async () => backupResponse({ accounts: [{ id: 1, name: 'A' }] }));
    await db.seedInitialData(connection);
    expect((await db.getAccounts()).map((account) => account.name)).toEqual(['A']);
  });
});
