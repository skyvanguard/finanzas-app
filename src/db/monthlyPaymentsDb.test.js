// Pagos del mes: la lista, registrar un pago con su movimiento, marcarlo, y
// qué pasa con todo eso al borrar cuentas, exportar e importar.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { freshPaymentsDatabase } from '../test/freshDatabase';
import { MARKED, PENDING, REGISTERED, monthRows } from '../domain/monthlyPayments';

const TODAY = '2026-12-24';
const MONTH = '2026-12';
let db;

const paymentById = async (id) => (await db.getMonthlyPayments()).find((payment) => payment.id === id);
const accountById = async (id) => (await db.getAccounts()).find((account) => account.id === id);
const transactionById = async (id) => (await db.getTransactions()).find((transaction) => transaction.id === id);

// Estado del pago en un mes, tal como lo vería la pantalla.
const statusIn = async (paymentId, month = MONTH) => {
  const rows = monthRows({
    payments: await db.getMonthlyPayments(),
    loans: await db.getLoans(),
    transactions: await db.getTransactions(),
    month,
    today: TODAY,
  });
  return rows.find((row) => row.kind === 'payment' && row.payment.id === paymentId)?.status ?? null;
};

// Cuenta bancaria con una subdivisión, una billetera, una cuenta en dólares y
// una categoría de gasto.
const createWorld = async () => {
  const bank = await db.addAccount({ name: 'Banco', type: 'bank', balance: 5_000_000 });
  const rent = await db.addSubaccount(bank, { name: 'Alquiler', allocated: 2_000_000 });
  const wallet = await db.addAccount({ name: 'Billetera', type: 'digital', balance: 300_000 });
  const dollars = await db.addAccount({ name: 'Dólares', type: 'bank', currency: 'USD', balance: 50_000 });
  const category = await db.addCategory({ name: 'Techo', type: 'expense', color: '#3b82f6' });
  return { bank, rent, wallet, dollars, category };
};

const addPayment = (fields = {}, month = MONTH, options = undefined) =>
  db.addMonthlyPayment({ name: 'ALQUILER', group: 'Techo', amount: 1_500_000, ...fields }, month, options);

const expense = (accountId, fields = {}) => ({ type: 'expense', amount: 1_500_000, date: TODAY, accountId, ...fields });

beforeEach(async () => {
  // Solo la fecha: con todos los timers falsos, fake-indexeddb no avanza.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 24, 10, 0, 0));
  db = await freshPaymentsDatabase();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('la lista de pagos', () => {
  it('un pago nuevo va al final, en guaraníes, y aparece desde el mes en que se agrega', async () => {
    const first = await addPayment();
    const second = await addPayment({ name: '  Luz  del mes ', group: ' Servicios ', amount: null });

    expect(await paymentById(first)).toMatchObject({
      name: 'ALQUILER',
      group: 'Techo',
      amount: 1_500_000,
      currency: 'PYG',
      order: 1,
      fromMonth: MONTH,
      marks: [],
      remembered: null,
    });
    expect(await paymentById(second)).toMatchObject({ name: 'Luz del mes', group: 'Servicios', amount: null, order: 2 });
  });

  it('no acepta un pago sin nombre, un mes inválido ni una moneda desconocida', async () => {
    expect(() => addPayment({ name: '  ' })).toThrow('Escribe un nombre para el pago');
    expect(() => addPayment({}, 'diciembre')).toThrow('El mes no es válido');
    expect(() => addPayment({ currency: 'EUR' })).toThrow('Moneda no soportada');
    expect(await db.getMonthlyPayments()).toEqual([]);
  });

  it('editar cambia nombre, grupo y monto, pero no la moneda ni el historial', async () => {
    const id = await addPayment({ currency: 'USD', amount: 1299 });
    await db.markMonthlyPayment(id, MONTH, 1299);

    await db.updateMonthlyPayment(id, { name: 'Streaming', group: 'Pantallas', amount: 1499, currency: 'PYG' });

    expect(await paymentById(id)).toMatchObject({
      name: 'Streaming',
      group: 'Pantallas',
      amount: 1499,
      currency: 'USD',
      marks: [{ month: MONTH, amount: 1299 }],
    });
  });

  it('editar un pago que no existe avisa', async () => {
    await expect(db.updateMonthlyPayment(99, { name: 'X', amount: 1 })).rejects.toThrow('Pago no encontrado');
  });

  it('quitar un pago que nunca se hizo lo borra', async () => {
    const id = await addPayment();
    expect(await db.removeMonthlyPayment(id, MONTH)).toBe('deleted');
    expect(await db.getMonthlyPayments()).toEqual([]);
  });

  it('quitar un pago ya hecho lo saca desde el mes siguiente: los meses hechos no cambian', async () => {
    const id = await addPayment({}, '2026-11');
    await db.markMonthlyPayment(id, '2026-11', 1_500_000);
    await db.markMonthlyPayment(id, MONTH, 1_500_000);

    expect(await db.removeMonthlyPayment(id, MONTH)).toBe('archived');

    expect(await statusIn(id, '2026-11')).toBe(MARKED);
    expect(await statusIn(id, MONTH)).toBe(MARKED);
    expect(await statusIn(id, '2027-01')).toBeNull();
  });

  it('quitar un pago hecho en meses anteriores lo saca desde el mes que se mira', async () => {
    const id = await addPayment({}, '2026-10');
    await db.markMonthlyPayment(id, '2026-10', 1);

    await db.removeMonthlyPayment(id, MONTH);

    expect((await paymentById(id)).archivedFrom).toBe(MONTH);
    expect(await statusIn(id, '2026-11')).toBe(PENDING);
    expect(await statusIn(id, MONTH)).toBeNull();
  });

  it('subir y bajar cambia el orden entre los pagos del mes', async () => {
    const a = await addPayment({ name: 'A' });
    const b = await addPayment({ name: 'B' });
    const c = await addPayment({ name: 'C' });
    const names = async () =>
      (await db.getMonthlyPayments()).sort((x, y) => x.order - y.order).map((payment) => payment.name);

    await db.moveMonthlyPayment(c, db.MOVE_UP, MONTH);
    expect(await names()).toEqual(['A', 'C', 'B']);
    await db.moveMonthlyPayment(a, db.MOVE_DOWN, MONTH);
    expect(await names()).toEqual(['C', 'A', 'B']);
    await db.moveMonthlyPayment(c, db.MOVE_UP, MONTH);
    await db.moveMonthlyPayment(b, db.MOVE_DOWN, MONTH);
    expect(await names()).toEqual(['C', 'A', 'B']);
  });

  it('al mover se saltea un pago que no aparece en ese mes', async () => {
    const a = await addPayment({ name: 'A' });
    const hidden = await addPayment({ name: 'QUITADO' });
    await db.markMonthlyPayment(hidden, '2026-10', 1);
    await db.removeMonthlyPayment(hidden, '2026-11');
    const c = await addPayment({ name: 'C' });

    await db.moveMonthlyPayment(c, db.MOVE_UP, MONTH);

    expect((await paymentById(c)).order).toBeLessThan((await paymentById(a)).order);
  });
});

describe('registrar un pago con un gasto', () => {
  it('guarda el gasto vinculado, descuenta de la cuenta y de la subdivisión, y deja el pago hecho', async () => {
    const { bank, rent, category } = await createWorld();
    const payment = await addPayment();

    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank, { subaccountId: rent, categoryId: category }));

    expect(await transactionById(id)).toMatchObject({
      type: 'expense',
      amount: 1_500_000,
      currency: 'PYG',
      description: 'ALQUILER',
      accountId: bank,
      subaccountId: rent,
      categoryId: category,
      accountName: 'Banco',
      subaccountName: 'Alquiler',
      date: TODAY,
      monthlyPaymentId: payment,
      paymentMonth: MONTH,
    });
    const account = await accountById(bank);
    expect(account.balance).toBe(3_500_000);
    expect(account.subaccounts[0].allocated).toBe(500_000);
    expect(await statusIn(payment)).toBe(REGISTERED);
  });

  it('recuerda con qué se registró, para proponerlo el mes que viene', async () => {
    const { bank, rent, category } = await createWorld();
    const payment = await addPayment();

    await db.registerMonthlyPayment(payment, MONTH, expense(bank, { subaccountId: rent, categoryId: category }));

    expect((await paymentById(payment)).remembered).toEqual({
      type: 'expense',
      accountId: bank,
      subaccountId: rent,
      toAccountId: null,
      toSubaccountId: null,
      categoryId: category,
    });
  });

  it('el mes del pago no depende de la fecha del movimiento', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment({}, '2026-11');

    await db.registerMonthlyPayment(payment, '2026-11', expense(bank, { date: '2026-12-02' }));

    expect(await statusIn(payment, '2026-11')).toBe(REGISTERED);
    expect(await statusIn(payment, MONTH)).toBe(PENDING);
  });

  it('usa la descripción que se escriba, y el monto que se pagó aunque no sea el previsto', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();

    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank, { amount: 1_480_000, description: ' Con descuento ' }));

    expect(await transactionById(id)).toMatchObject({ amount: 1_480_000, description: 'Con descuento' });
    expect((await accountById(bank)).balance).toBe(3_520_000);
  });

  it('no se registra dos veces el mismo mes, y el segundo intento no mueve plata', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await expect(db.registerMonthlyPayment(payment, MONTH, expense(bank))).rejects.toThrow('ya está registrado');

    expect(await db.getTransactions()).toHaveLength(1);
    expect((await accountById(bank)).balance).toBe(3_500_000);
  });

  it('con una cuenta de otra moneda no guarda nada', async () => {
    const { dollars } = await createWorld();
    const payment = await addPayment();

    await expect(db.registerMonthlyPayment(payment, MONTH, expense(dollars))).rejects.toThrow(
      'La cuenta debe ser de la misma moneda que el pago',
    );

    expect(await db.getTransactions()).toEqual([]);
    expect((await accountById(dollars)).balance).toBe(50_000);
    expect((await paymentById(payment)).remembered).toBeNull();
  });

  it('un pago en dólares se registra en centavos desde una cuenta en dólares', async () => {
    const { dollars } = await createWorld();
    const payment = await addPayment({ name: 'STREAMING', currency: 'USD', amount: 1299 });

    const id = await db.registerMonthlyPayment(payment, MONTH, expense(dollars, { amount: 1299 }));

    expect((await transactionById(id)).currency).toBe('USD');
    expect((await accountById(dollars)).balance).toBe(48_701);
  });

  it('rechaza una cuenta que no existe, un monto vacío, un ingreso y un pago que no existe', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();

    await expect(db.registerMonthlyPayment(payment, MONTH, expense(999))).rejects.toThrow('Cuenta no encontrada');
    expect(() => db.registerMonthlyPayment(payment, MONTH, expense(bank, { amount: 0 }))).toThrow('Escribe el monto del pago');
    expect(() => db.registerMonthlyPayment(payment, MONTH, { ...expense(bank), type: 'income' })).toThrow(
      'gasto o como transferencia',
    );
    expect(() => db.registerMonthlyPayment(payment, 'x', expense(bank))).toThrow('El mes no es válido');
    await expect(db.registerMonthlyPayment(99, MONTH, expense(bank))).rejects.toThrow('Pago no encontrado');
    expect(await db.getTransactions()).toEqual([]);
  });

  it('borrar el movimiento devuelve la plata y deja el pago pendiente', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await db.deleteTransaction(id);

    expect((await accountById(bank)).balance).toBe(5_000_000);
    expect(await statusIn(payment)).toBe(PENDING);
  });
});

describe('registrar un pago con una transferencia', () => {
  const transfer = (from, to, fields = {}) => ({
    type: 'transfer',
    amount: 400_000,
    date: TODAY,
    fromAccountId: from,
    toAccountId: to,
    ...fields,
  });

  it('pasa la plata a la subdivisión de destino y deja el pago hecho', async () => {
    const { bank, rent, wallet } = await createWorld();
    const payment = await addPayment({ name: 'INYECTAR ALQUILER', amount: 400_000 });

    const id = await db.registerMonthlyPayment(payment, MONTH, transfer(wallet, bank, { toSubaccountId: rent }));

    expect(await transactionById(id)).toMatchObject({
      type: 'transfer',
      amount: 400_000,
      description: 'INYECTAR ALQUILER',
      fromAccountId: wallet,
      toAccountId: bank,
      fromSubaccountId: null,
      toSubaccountId: rent,
      fromAccountName: 'Billetera',
      toAccountName: 'Banco',
      monthlyPaymentId: payment,
      paymentMonth: MONTH,
    });
    expect((await accountById(wallet)).balance).toBe(-100_000);
    const destination = await accountById(bank);
    expect(destination.balance).toBe(5_400_000);
    expect(destination.subaccounts[0].allocated).toBe(2_400_000);
    expect(await statusIn(payment)).toBe(REGISTERED);
  });

  it('recuerda origen y destino, y conserva la categoría de un gasto anterior', async () => {
    const { bank, rent, wallet, category } = await createWorld();
    const payment = await addPayment({}, '2026-11');
    await db.registerMonthlyPayment(payment, '2026-11', expense(bank, { categoryId: category }));

    await db.registerMonthlyPayment(payment, MONTH, transfer(wallet, bank, { toSubaccountId: rent }));

    expect((await paymentById(payment)).remembered).toEqual({
      type: 'transfer',
      accountId: wallet,
      subaccountId: null,
      toAccountId: bank,
      toSubaccountId: rent,
      categoryId: category,
    });
  });

  it('entre cuentas de monedas distintas no guarda nada', async () => {
    const { bank, dollars } = await createWorld();
    const payment = await addPayment();

    await expect(db.registerMonthlyPayment(payment, MONTH, transfer(bank, dollars))).rejects.toThrow(
      'Las cuentas deben ser de la misma moneda',
    );
    expect(await db.getTransactions()).toEqual([]);
  });

  it('una transferencia común sigue sin vínculo con ningún pago', async () => {
    const { bank, wallet } = await createWorld();
    const id = await db.addTransfer({ amount: 1000, fromAccountId: bank, toAccountId: wallet, date: TODAY });
    expect(await transactionById(id)).not.toHaveProperty('monthlyPaymentId');
  });
});

describe('solo marcar', () => {
  it('deja el pago hecho sin movimiento y sin tocar saldos', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();

    await db.markMonthlyPayment(payment, MONTH, 1_500_000);

    expect(await statusIn(payment)).toBe(MARKED);
    expect(await db.getTransactions()).toEqual([]);
    expect((await accountById(bank)).balance).toBe(5_000_000);
  });

  it('desmarcar lo deja pendiente', async () => {
    const payment = await addPayment();
    await db.markMonthlyPayment(payment, MONTH, 1_500_000);

    await db.unmarkMonthlyPayment(payment, MONTH);

    expect(await statusIn(payment)).toBe(PENDING);
  });

  it('un monto que no es un entero positivo se guarda como cero', async () => {
    const payment = await addPayment({ amount: null });
    await db.markMonthlyPayment(payment, MONTH, null);
    expect((await paymentById(payment)).marks).toEqual([{ month: MONTH, amount: 0 }]);
  });

  it('no se marca un pago que ya tiene su movimiento ese mes', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await expect(db.markMonthlyPayment(payment, MONTH, 1)).rejects.toThrow('ya está registrado');
  });

  it('registrar un pago que estaba solo marcado reemplaza la marca', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    await db.markMonthlyPayment(payment, MONTH, 1_500_000);

    await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    expect((await paymentById(payment)).marks).toEqual([]);
    expect(await statusIn(payment)).toBe(REGISTERED);
  });
});

describe('editar el movimiento de un pago', () => {
  it('cambiarle la fecha o intentar cambiarle el vínculo no lo mueve de pago ni de mes', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await db.updateTransaction(id, { date: '2027-01-03', monthlyPaymentId: 77, paymentMonth: '2027-01' });

    expect(await transactionById(id)).toMatchObject({ date: '2027-01-03', monthlyPaymentId: payment, paymentMonth: MONTH });
    expect(await statusIn(payment)).toBe(REGISTERED);
  });

  it('puede pasar de gasto a transferencia', async () => {
    const { bank, wallet } = await createWorld();
    const payment = await addPayment();
    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await db.updateTransaction(id, { type: 'transfer', accountId: null, fromAccountId: bank, toAccountId: wallet });

    expect(await transactionById(id)).toMatchObject({ type: 'transfer', monthlyPaymentId: payment });
    expect((await accountById(wallet)).balance).toBe(1_800_000);
  });

  it('no puede pasar a ser un ingreso', async () => {
    const { bank } = await createWorld();
    const payment = await addPayment();
    const id = await db.registerMonthlyPayment(payment, MONTH, expense(bank));

    await expect(db.updateTransaction(id, { type: 'income' })).rejects.toThrow('no puede pasar a ser un ingreso');
    expect((await accountById(bank)).balance).toBe(3_500_000);
  });

  it('editar un movimiento común no le agrega ningún vínculo', async () => {
    const { bank } = await createWorld();
    const id = await db.addTransaction({ type: 'expense', amount: 100, accountId: bank, date: TODAY });

    await db.updateTransaction(id, { amount: 200, monthlyPaymentId: 5, paymentMonth: MONTH, type: 'income' });

    expect((await transactionById(id)).type).toBe('income');
  });
});

describe('borrar lo que un pago recordaba', () => {
  const rememberedOf = async (id) => (await paymentById(id)).remembered;

  it('al borrar la cuenta, el pago deja de recordarla', async () => {
    const { bank, rent, category } = await createWorld();
    const payment = await addPayment();
    await db.registerMonthlyPayment(payment, MONTH, expense(bank, { subaccountId: rent, categoryId: category }));

    await db.deleteAccount(bank);

    expect(await rememberedOf(payment)).toMatchObject({ accountId: null, subaccountId: null, categoryId: category });
  });

  it('al borrar la subdivisión, el pago conserva la cuenta', async () => {
    const { bank, rent } = await createWorld();
    const payment = await addPayment();
    await db.registerMonthlyPayment(payment, MONTH, expense(bank, { subaccountId: rent }));

    await db.deleteSubaccount(bank, rent);

    expect(await rememberedOf(payment)).toMatchObject({ accountId: bank, subaccountId: null });
  });

  it('al borrar la categoría, el pago deja de recordarla', async () => {
    const { bank, category } = await createWorld();
    const payment = await addPayment();
    await db.registerMonthlyPayment(payment, MONTH, expense(bank, { categoryId: category }));

    await db.deleteCategory(category);

    expect(await rememberedOf(payment)).toMatchObject({ accountId: bank, categoryId: null });
    expect(await db.getCategories()).toEqual([]);
  });
});

describe('disponible inicial y colores de grupo', () => {
  it('el disponible de un mes vale hacia adelante y no cambia los meses anteriores', async () => {
    await db.savePaymentBudget('2026-11', 18_000_000);
    await db.savePaymentBudget(MONTH, 20_000_000);

    expect((await db.getPaymentSettings()).budgets).toEqual([
      { month: '2026-11', amount: 18_000_000 },
      { month: MONTH, amount: 20_000_000 },
    ]);
  });

  it('rechaza un disponible que no es un monto', async () => {
    expect(() => db.savePaymentBudget(MONTH, -1)).toThrow('Escribe un monto');
    expect(() => db.savePaymentBudget(MONTH, 10.5)).toThrow('Escribe un monto');
    expect(() => db.savePaymentBudget(MONTH, undefined)).toThrow('Escribe un monto');
  });

  it('dejar el disponible sin definir vale desde ese mes y no borra los anteriores', async () => {
    await db.savePaymentBudget('2026-11', 18_000_000);
    await db.savePaymentBudget(MONTH, null);

    expect((await db.getPaymentSettings()).budgets).toEqual([
      { month: '2026-11', amount: 18_000_000 },
      { month: MONTH, amount: null },
    ]);
  });

  it('el color del grupo se guarda junto con el pago, e ignora lo que no es un color', async () => {
    await addPayment({}, MONTH, { groupColor: '#3b82f6' });
    const light = await addPayment({ name: 'LUZ', group: ' Servicios ' }, MONTH, { groupColor: '#f59e0b' });
    await addPayment({ name: 'MALO', group: 'Malo' }, MONTH, { groupColor: 'url(http://x)' });
    await addPayment({ name: 'SUELTO', group: '' }, MONTH, { groupColor: '#000000' });
    await addPayment({ name: 'GAS', group: 'Sin color' });

    expect((await db.getPaymentSettings()).groupColors).toEqual({ Techo: '#3b82f6', Servicios: '#f59e0b' });

    await db.updateMonthlyPayment(light, { name: 'LUZ', group: 'Casa', amount: null }, { groupColor: '#22c55e' });
    await db.updateMonthlyPayment(light, { name: 'LUZ', group: 'Techo', amount: null });
    expect((await db.getPaymentSettings()).groupColors).toEqual({
      Techo: '#3b82f6',
      Servicios: '#f59e0b',
      Casa: '#22c55e',
    });
  });

  it('un grupo puede llamarse como algo que todo objeto trae heredado', async () => {
    await addPayment({ group: 'constructor' }, MONTH, { groupColor: '#3b82f6' });
    await addPayment({ name: 'LUZ', group: '__proto__' }, MONTH, { groupColor: '#f59e0b' });

    const { groupColors } = await db.getPaymentSettings();
    expect(Object.entries(groupColors)).toEqual([['constructor', '#3b82f6'], ['__proto__', '#f59e0b']]);
    expect(Object.getPrototypeOf(groupColors)).toBe(Object.prototype);
  });

  it('si el pago no se puede guardar, tampoco queda el color de su grupo', async () => {
    expect(() => addPayment({ name: ' ' }, MONTH, { groupColor: '#3b82f6' })).toThrow('Escribe un nombre');
    await expect(
      db.updateMonthlyPayment(999, { name: 'LUZ', group: 'Servicios', amount: null }, { groupColor: '#f59e0b' }),
    ).rejects.toThrow('Pago no encontrado');

    expect((await db.getPaymentSettings()).groupColors).toEqual({});
  });

  it('sin nada guardado devuelve listas vacías', async () => {
    expect(await db.getPaymentSettings()).toEqual({ groupColors: {}, budgets: [] });
  });
});

describe('backup con pagos del mes', () => {
  // Una base con un pago registrado en noviembre, marcado en diciembre, con
  // color de grupo y disponible inicial.
  const createHistory = async () => {
    const world = await createWorld();
    const payment = await addPayment({}, '2026-11', { groupColor: '#3b82f6' });
    await db.registerMonthlyPayment(payment, '2026-11', expense(world.bank, { date: '2026-11-05', categoryId: world.category }));
    await db.markMonthlyPayment(payment, MONTH, 1_500_000);
    await db.savePaymentBudget(MONTH, 20_000_000);
    return { ...world, payment };
  };

  it('el backup es de formato 1.4.0 y lleva la lista con sus marcas', async () => {
    const { payment } = await createHistory();

    const exported = JSON.parse(await db.exportData());

    expect(exported.version).toBe('1.4.0');
    expect(exported.monthlyPayments).toEqual([await paymentById(payment)]);
    expect(exported.transactions[0]).toMatchObject({ monthlyPaymentId: payment, paymentMonth: '2026-11' });
  });

  it('importado en otra base deja los mismos pagos, hechos en los mismos meses', async () => {
    const { payment } = await createHistory();
    const exported = await db.exportData();
    const original = await db.getMonthlyPayments();

    db = await freshPaymentsDatabase();
    const result = await db.importData(exported);

    expect(result).toEqual({ keptMonthlyPayments: false });
    expect(await db.getMonthlyPayments()).toEqual(original);
    expect(await statusIn(payment, '2026-11')).toBe(REGISTERED);
    expect(await statusIn(payment, MONTH)).toBe(MARKED);
    expect(await db.getPaymentSettings()).toEqual({
      groupColors: { Techo: '#3b82f6' },
      budgets: [{ month: MONTH, amount: 20_000_000 }],
    });
  });

  it('un backup 1.4.0 sin pagos reemplaza la lista por una vacía', async () => {
    await createHistory();
    const empty = { accounts: [], categories: [], transactions: [], monthlyPayments: [], settings: [], version: '1.4.0' };

    expect(await db.importData(JSON.stringify(empty))).toEqual({ keptMonthlyPayments: false });

    expect(await db.getMonthlyPayments()).toEqual([]);
    expect(await db.getPaymentSettings()).toEqual({ groupColors: {}, budgets: [] });
  });

  it('un backup de un formato anterior conserva la lista, sus marcas, colores y disponible', async () => {
    const { payment } = await createHistory();
    const older = JSON.parse(await db.exportData());
    older.version = '1.3.0';
    delete older.monthlyPayments;
    older.settings = older.settings.filter((setting) => setting.key === 'initialized');

    expect(await db.importData(JSON.stringify(older))).toEqual({ keptMonthlyPayments: true });

    expect(await paymentById(payment)).toMatchObject({ name: 'ALQUILER', marks: [{ month: MONTH, amount: 1_500_000 }] });
    expect(await db.getPaymentSettings()).toEqual({
      groupColors: { Techo: '#3b82f6' },
      budgets: [{ month: MONTH, amount: 20_000_000 }],
    });
  });

  it('de un backup anterior no se cree ningún vínculo con pagos: sus movimientos entran como comunes', async () => {
    const { payment } = await createHistory();
    const older = JSON.parse(await db.exportData());
    older.version = '1.3.0';

    await db.importData(JSON.stringify(older));

    const [movement] = await db.getTransactions();
    expect(movement).not.toHaveProperty('monthlyPaymentId');
    expect(movement).not.toHaveProperty('paymentMonth');
    expect(await statusIn(payment, '2026-11')).toBe(PENDING);
    expect(await statusIn(payment, MONTH)).toBe(MARKED);
  });

  it('un backup anterior con otras cuentas hace olvidar las que ya no existen', async () => {
    const { payment } = await createHistory();
    const other = { accounts: [{ id: 50, name: 'Otra', type: 'bank', balance: 0 }], categories: [], version: '1.3.0' };

    await db.importData(JSON.stringify(other));

    expect((await paymentById(payment)).remembered).toEqual({
      type: 'expense',
      accountId: null,
      subaccountId: null,
      toAccountId: null,
      toSubaccountId: null,
      categoryId: null,
    });
  });

  it('con un backup anterior, el destino recordado de una transferencia tampoco pasa a ser otra cuenta', async () => {
    const { payment, bank, rent, wallet } = await createHistory();
    await db.unmarkMonthlyPayment(payment, MONTH);
    await db.registerMonthlyPayment(payment, MONTH, {
      type: 'transfer',
      amount: 100_000,
      date: TODAY,
      fromAccountId: wallet,
      toAccountId: bank,
      toSubaccountId: rent,
    });
    const other = {
      version: '1.3.0',
      accounts: [
        { id: wallet, name: 'Billetera', type: 'digital', balance: 0 },
        { id: bank, name: 'Banco', type: 'bank', balance: 0, subaccounts: [{ id: rent, name: 'Vacaciones', allocated: 0 }] },
      ],
    };

    await db.importData(JSON.stringify(other));

    expect((await paymentById(payment)).remembered).toEqual({
      type: 'transfer',
      accountId: wallet,
      subaccountId: null,
      toAccountId: bank,
      toSubaccountId: null,
      categoryId: null,
    });
  });

  it('un backup anterior donde el mismo id es otra cuenta u otra categoría no deja nada recordado', async () => {
    const { payment, bank, category } = await createHistory();
    const other = {
      version: '1.3.0',
      accounts: [{ id: bank, name: 'Tarjeta', type: 'bank', balance: 0 }],
      categories: [{ id: category, name: 'Comida', type: 'expense', color: '#3b82f6' }],
    };

    await db.importData(JSON.stringify(other));

    expect((await paymentById(payment)).remembered).toMatchObject({ accountId: null, categoryId: null });
  });

  it('un backup anterior con las mismas cuentas y categorías conserva lo recordado', async () => {
    const { payment, bank, rent, category } = await createHistory();
    await db.unmarkMonthlyPayment(payment, MONTH);
    await db.registerMonthlyPayment(payment, MONTH, expense(bank, { subaccountId: rent, categoryId: category }));
    const older = JSON.parse(await db.exportData());
    older.version = '1.3.0';
    delete older.monthlyPayments;

    await db.importData(JSON.stringify(older));

    expect((await paymentById(payment)).remembered).toMatchObject({ accountId: bank, subaccountId: rent, categoryId: category });
  });

  it('importar un backup anterior en una base sin pagos no avisa que conservó nada', async () => {
    const backup = { accounts: [], categories: [], transactions: [], version: '1.3.0' };
    expect(await db.importData(JSON.stringify(backup))).toEqual({ keptMonthlyPayments: false });
  });

  it('quita el vínculo que apunta a un pago que el backup no trae, o que está en un ingreso', async () => {
    const backup = {
      version: '1.4.0',
      accounts: [{ id: 1, name: 'Banco', type: 'bank', balance: 0 }],
      monthlyPayments: [{ id: 1, name: 'AGUA', amount: 38_000, order: 1, fromMonth: MONTH }],
      transactions: [
        { id: 1, type: 'expense', amount: 1, accountId: 1, date: TODAY, monthlyPaymentId: 1, paymentMonth: MONTH },
        { id: 2, type: 'expense', amount: 1, accountId: 1, date: TODAY, monthlyPaymentId: 9, paymentMonth: MONTH },
        { id: 3, type: 'income', amount: 1, accountId: 1, date: TODAY, monthlyPaymentId: 1, paymentMonth: '2026-11' },
        { id: 4, type: 'expense', amount: 1, accountId: 1, date: TODAY, monthlyPaymentId: 1, paymentMonth: 'noviembre' },
        { id: 5, type: 'expense', amount: 1, accountId: 1, date: TODAY, paymentMonth: MONTH },
      ],
    };

    await db.importData(JSON.stringify(backup));

    const linked = (await db.getTransactions()).filter((transaction) => 'monthlyPaymentId' in transaction || 'paymentMonth' in transaction);
    expect(linked.map((transaction) => transaction.id)).toEqual([1]);
  });

  it('quita el vínculo de un movimiento en otra moneda que la del pago', async () => {
    const backup = {
      version: '1.4.0',
      accounts: [
        { id: 1, name: 'Banco', type: 'bank', balance: 0 },
        { id: 2, name: 'Dólares', type: 'bank', balance: 0, currency: 'USD' },
      ],
      monthlyPayments: [
        { id: 1, name: 'AGUA', amount: 38_000, order: 1, fromMonth: MONTH },
        { id: 2, name: 'HOSTING', amount: 1_299, currency: 'USD', order: 2, fromMonth: MONTH },
      ],
      transactions: [
        { id: 1, type: 'expense', amount: 1, accountId: 2, currency: 'USD', date: TODAY, monthlyPaymentId: 1, paymentMonth: MONTH },
        { id: 2, type: 'expense', amount: 1, accountId: 2, currency: 'USD', date: TODAY, monthlyPaymentId: 2, paymentMonth: MONTH },
        { id: 3, type: 'expense', amount: 1, accountId: 1, date: TODAY, monthlyPaymentId: 2, paymentMonth: '2026-11' },
      ],
    };

    await db.importData(JSON.stringify(backup));

    const linked = (await db.getTransactions()).filter((transaction) => 'monthlyPaymentId' in transaction);
    expect(linked.map((transaction) => transaction.id)).toEqual([2]);
  });

  it('un pago sin id entra aunque venga antes que otro que usa el id que le tocaría', async () => {
    const backup = {
      version: '1.4.0',
      accounts: [],
      monthlyPayments: [{ name: 'SIN ID', order: 2 }, { id: 1, name: 'CON ID', order: 1 }],
    };

    await db.importData(JSON.stringify(backup));

    expect((await db.getMonthlyPayments()).map((payment) => [payment.id, payment.name])).toEqual([
      [1, 'CON ID'],
      [2, 'SIN ID'],
    ]);
  });

  it('un id desmesurado en el backup no deja trabado el alta de pagos', async () => {
    const backup = {
      version: '1.4.0',
      accounts: [],
      monthlyPayments: [{ id: 2 ** 53, name: 'ENORME' }, { id: 2 ** 40, name: 'GRANDE' }],
      transactions: [],
    };

    await db.importData(JSON.stringify(backup));
    const added = await addPayment({ name: 'NUEVO' });

    expect((await db.getMonthlyPayments()).map((payment) => payment.id)).toEqual([1, 2, 3]);
    expect(added).toBe(3);
  });

  it('deja en su forma lo que trae cada pago: textos, monto, marcas, meses y lo recordado', async () => {
    const backup = {
      version: '1.4.0',
      accounts: [{ id: 1, name: 'Banco', type: 'bank', balance: 0, subaccounts: [{ id: 2, name: 'Agua' }] }],
      categories: [{ id: 3, name: 'Servicios', type: 'expense', color: '#3b82f6' }],
      monthlyPayments: [
        {
          id: 1,
          name: `  ${'x'.repeat(200)} `,
          group: 7,
          amount: '38.000',
          order: 'primero',
          fromMonth: 'siempre',
          archivedFrom: '2027-02',
          marks: [{ month: MONTH, amount: -5 }, { month: 'x', amount: 1 }, null, { month: '2026-11', amount: 100 }],
          remembered: { type: 'otro', accountId: 1, subaccountId: 9, toAccountId: 8, toSubaccountId: 2, categoryId: 3, extra: 'x' },
        },
        { id: 'dos', name: '', amount: 500, remembered: 'nada' },
      ],
      settings: [
        { key: 'paymentGroupColors', value: { Servicios: '#f59e0b', Malo: 'url(http://x)' } },
        { key: 'paymentBudgets', value: [{ month: MONTH, amount: 5 }, { month: 'x', amount: 1 }, 'y'] },
      ],
    };

    await db.importData(JSON.stringify(backup));

    const [first, second] = await db.getMonthlyPayments();
    expect(first).toEqual({
      id: 1,
      name: 'x'.repeat(60),
      group: '7',
      amount: null,
      order: 0,
      archivedFrom: '2027-02',
      marks: [{ month: '2026-11', amount: 100 }, { month: MONTH, amount: 0 }],
      remembered: { type: 'expense', accountId: 1, subaccountId: null, toAccountId: null, toSubaccountId: null, categoryId: 3 },
    });
    expect(second).toMatchObject({ id: 2, name: 'Pago', amount: 500, marks: [], remembered: null });
    expect(await db.getPaymentSettings()).toEqual({
      groupColors: { Servicios: '#f59e0b' },
      budgets: [{ month: MONTH, amount: 5 }],
    });
  });

  it('rechaza un backup con un pago en una moneda desconocida, sin borrar nada', async () => {
    const { payment } = await createHistory();
    const bad = { version: '1.4.0', accounts: [], monthlyPayments: [{ id: 1, name: 'X', currency: 'EUR' }] };

    await expect(db.importData(JSON.stringify(bad))).rejects.toThrow('moneda desconocida "EUR" en "monthlyPayments"');
    await expect(db.importData(JSON.stringify({ version: '1.4.0', accounts: [], monthlyPayments: 'x' }))).rejects.toThrow(
      '"monthlyPayments" no es una lista',
    );

    expect(await paymentById(payment)).toBeDefined();
    expect(await db.getAccounts()).toHaveLength(3);
  });

  it('un archivo que solo trae pagos del mes no es un backup', async () => {
    await expect(db.importData(JSON.stringify({ version: '1.4.0', monthlyPayments: [] }))).rejects.toThrow(
      'no tiene datos de cuentas',
    );
  });
});

describe('traer la lista de Pagos Mensuales', () => {
  const pagosFile = () => ({
    payments: [
      { id: 1, name: 'ALQUILER', amount: '1.500.000', category: 'Techo', order: 1, paid: true },
      { id: 2, name: 'LUZ', amount: 'variable', category: 'Servicios', order: 2, paid: false },
      { id: 3, name: 'AUTO', amount: '500.000', category: 'Préstamos', order: 3, paid: false },
    ],
    settings: [
      { key: 'budget', value: 20_000_000 },
      { key: 'categoryColors', value: { Techo: '#3b82f6', Servicios: '#f59e0b' } },
    ],
    exportedAt: '2026-12-24T13:00:00.000Z',
  });

  it('agrega los pagos, sus colores y el disponible, sin la cuota del préstamo', async () => {
    const { bank, rent } = await createWorld();
    await db.addLoan({ name: 'Auto', totalInstallments: 12, paidInstallments: 4, monthlyPayment: 500_000, dueDay: 28, accountId: bank });

    const plan = await db.importPagosList(pagosFile());

    expect(plan.skippedAsLoans).toEqual(['AUTO']);
    const payments = await db.getMonthlyPayments();
    expect(payments.map((payment) => [payment.name, payment.amount, payment.group, payment.order])).toEqual([
      ['ALQUILER', 1_500_000, 'Techo', 1],
      ['LUZ', null, 'Servicios', 2],
    ]);
    expect(payments[0].marks).toEqual([{ month: MONTH, amount: 1_500_000 }]);
    expect(payments[0].remembered).toMatchObject({ accountId: bank, subaccountId: rent });
    expect(payments[0].createdAt).toBeTypeOf('string');
    expect(await db.getPaymentSettings()).toEqual({
      groupColors: { Techo: '#3b82f6', Servicios: '#f59e0b' },
      budgets: [{ month: MONTH, amount: 20_000_000 }],
    });
    expect(await db.getTransactions()).toEqual([]);
  });

  it('traer el mismo archivo otra vez no duplica nada ni pisa lo que ya se cambió', async () => {
    await db.importPagosList(pagosFile());
    const [rentPayment] = await db.getMonthlyPayments();
    await db.updateMonthlyPayment(rentPayment.id, rentPayment, { groupColor: '#000000' });
    await db.savePaymentBudget(MONTH, 15_000_000);

    const plan = await db.importPagosList(pagosFile());

    expect(plan.items).toEqual([]);
    expect(plan.skippedAsExisting).toEqual(['ALQUILER', 'LUZ', 'AUTO']);
    expect(await db.getMonthlyPayments()).toHaveLength(3);
    expect(await db.getPaymentSettings()).toEqual({
      groupColors: { Techo: '#000000', Servicios: '#f59e0b' },
      budgets: [{ month: MONTH, amount: 15_000_000 }],
    });
  });

  it('no pisa un "sin disponible inicial" elegido a propósito', async () => {
    await db.savePaymentBudget(MONTH, null);

    await db.importPagosList(pagosFile());

    expect((await db.getPaymentSettings()).budgets).toEqual([{ month: MONTH, amount: null }]);
  });

  it('un archivo que no es de Pagos Mensuales no escribe nada', async () => {
    await expect(db.importPagosList({ accounts: [] })).rejects.toThrow('no es un respaldo de Pagos Mensuales');
    expect(await db.getMonthlyPayments()).toEqual([]);
    expect(await db.getPaymentSettings()).toEqual({ groupColors: {}, budgets: [] });
  });
});

describe('actualizar desde la versión anterior de la base', () => {
  it('una base de la versión 1 con datos se abre con todo y con la lista de pagos vacía', async () => {
    vi.resetModules();
    globalThis.indexedDB = new IDBFactory();
    const { openDB } = await import('idb');
    const old = await openDB('finanzas-db', 1, {
      upgrade(database) {
        for (const store of ['accounts', 'categories', 'transactions', 'loans', 'incomes']) {
          database.createObjectStore(store, { keyPath: 'id', autoIncrement: true });
        }
        database.createObjectStore('settings', { keyPath: 'key' });
      },
    });
    await old.put('accounts', { id: 4, name: 'Banco', type: 'bank', balance: 750_000, currency: 'PYG' });
    await old.put('transactions', { id: 9, type: 'expense', amount: 100, accountId: 4, date: '2026-12-01' });
    await old.put('settings', { key: 'initialized', value: true });
    old.close();

    const database = await import('./database.js');
    const payments = await import('./monthlyPaymentsDb.js');

    expect(await database.getAccounts()).toEqual([{ id: 4, name: 'Banco', type: 'bank', balance: 750_000, currency: 'PYG' }]);
    expect(await database.getTransactions()).toHaveLength(1);
    expect(await payments.getMonthlyPayments()).toEqual([]);
    const id = await payments.addMonthlyPayment({ name: 'AGUA', amount: 38_000 }, MONTH);
    await payments.registerMonthlyPayment(id, MONTH, { type: 'expense', amount: 38_000, date: TODAY, accountId: 4 });
    expect((await database.getAccounts())[0].balance).toBe(712_000);
  });
});
