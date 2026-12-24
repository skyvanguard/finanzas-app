// Préstamos: el pago de una cuota queda vinculado a su préstamo, borrarlo
// devuelve la cuota, y cada préstamo sabe en qué mes vence su próxima cuota.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { freshDatabase } from '../test/freshDatabase';

const TODAY = '2026-12-24';
let db;

const loanById = async (id) => (await db.getLoans()).find((loan) => loan.id === id);
const accountById = async (id) => (await db.getAccounts()).find((account) => account.id === id);
const transactionById = async (id) => (await db.getTransactions()).find((transaction) => transaction.id === id);

// Cuenta con saldo y un préstamo de 12 cuotas con 4 pagadas que vence los 28.
const createLoan = async (fields = {}) => {
  const account = await db.addAccount({ name: 'Banco', type: 'bank', balance: 5_000_000 });
  const loan = await db.addLoan({
    name: 'Auto',
    totalInstallments: 12,
    paidInstallments: 4,
    monthlyPayment: 500_000,
    dueDay: 28,
    accountId: account,
    ...fields,
  });
  return { account, loan };
};

const pay = (loan, account, date = TODAY) => db.payLoanInstallment(loan, { accountId: account, date });

beforeEach(async () => {
  // Solo la fecha: con todos los timers falsos, fake-indexeddb no avanza.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 24, 10, 0, 0));
  db = await freshDatabase();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('próxima cuota al crear y editar', () => {
  it('un préstamo nuevo guarda el mes que se le indica', async () => {
    const { loan } = await createLoan({ nextDueMonth: '2027-02' });

    expect((await loanById(loan)).nextDueMonth).toBe('2027-02');
  });

  it('sin indicarlo, es este mes si el día de vencimiento no pasó', async () => {
    const { loan } = await createLoan({ dueDay: 28 });

    expect((await loanById(loan)).nextDueMonth).toBe('2026-12');
  });

  it('sin indicarlo, es el mes siguiente si el día ya pasó', async () => {
    const { loan } = await createLoan({ dueDay: 20 });

    expect((await loanById(loan)).nextDueMonth).toBe('2027-01');
  });

  it('editar el préstamo cambia el mes solo si llega uno válido', async () => {
    const { account, loan } = await createLoan();
    const data = { name: 'Auto', totalInstallments: 12, paidInstallments: 4, monthlyPayment: 500_000, dueDay: 28, accountId: account };

    await db.editLoan(loan, { ...data, nextDueMonth: '2027-03' });
    expect((await loanById(loan)).nextDueMonth).toBe('2027-03');

    await db.editLoan(loan, { ...data, nextDueMonth: 'marzo' });
    expect((await loanById(loan)).nextDueMonth).toBe('2027-03');

    await db.editLoan(loan, data);
    expect((await loanById(loan)).nextDueMonth).toBe('2027-03');
  });

  it('editar un préstamo que no existe devuelve null', async () => {
    expect(await db.editLoan(999, { name: 'X' })).toBeNull();
  });
});

describe('pago de cuotas', () => {
  it('el gasto queda vinculado al préstamo y el vencimiento pasa al mes siguiente', async () => {
    const { account, loan } = await createLoan();

    const paymentId = await pay(loan, account);

    const payment = await transactionById(paymentId);
    expect(payment.loanId).toBe(loan);
    expect(payment.description).toBe('Cuota 5/12 - Auto');
    expect(await loanById(loan)).toMatchObject({ paidInstallments: 5, nextDueMonth: '2027-01' });
    expect((await accountById(account)).balance).toBe(4_500_000);
  });

  it('dos pagos seguidos adelantan dos meses', async () => {
    const { account, loan } = await createLoan();

    await pay(loan, account);
    await pay(loan, account);

    expect(await loanById(loan)).toMatchObject({ paidInstallments: 6, nextDueMonth: '2027-02' });
  });

  it('si el pago falla, el préstamo no cambia', async () => {
    const { loan } = await createLoan();

    await expect(pay(loan, 999)).rejects.toThrow('Cuenta no encontrada');

    expect(await loanById(loan)).toMatchObject({ paidInstallments: 4, nextDueMonth: '2026-12' });
  });
});

describe('borrar el pago de una cuota', () => {
  it('devuelve la cuota al préstamo, el vencimiento y la plata a la cuenta', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);

    await db.deleteTransaction(paymentId);

    expect(await loanById(loan)).toMatchObject({ paidInstallments: 4, nextDueMonth: '2026-12' });
    expect((await accountById(account)).balance).toBe(5_000_000);
    expect(await transactionById(paymentId)).toBeUndefined();
  });

  it('borrar la última cuota de un préstamo terminado lo vuelve a dejar activo', async () => {
    const { account, loan } = await createLoan({ paidInstallments: 11 });
    const paymentId = await pay(loan, account);
    expect((await loanById(loan)).paidInstallments).toBe(12);

    await db.deleteTransaction(paymentId);

    expect(await loanById(loan)).toMatchObject({ paidInstallments: 11, nextDueMonth: '2026-12' });
  });

  it('nunca deja las cuotas pagadas por debajo de cero', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);
    await db.editLoan(loan, { name: 'Auto', totalInstallments: 12, paidInstallments: 0, monthlyPayment: 500_000, dueDay: 28, accountId: account });

    await db.deleteTransaction(paymentId);

    expect((await loanById(loan)).paidInstallments).toBe(0);
  });

  it('si el préstamo ya se borró, el gasto se borra igual', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);
    await db.deleteLoan(loan);

    await db.deleteTransaction(paymentId);

    expect(await transactionById(paymentId)).toBeUndefined();
    expect((await accountById(account)).balance).toBe(5_000_000);
  });

  it('un gasto común no toca ningún préstamo', async () => {
    const { account, loan } = await createLoan();
    const expenseId = await db.addTransaction({ type: 'expense', amount: 1000, accountId: account, date: TODAY });

    await db.deleteTransaction(expenseId);

    expect((await loanById(loan)).paidInstallments).toBe(4);
  });
});

describe('borrar un préstamo', () => {
  it('sus pagos quedan como gastos comunes, que ya pueden cambiar de tipo', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);

    await db.deleteLoan(loan);

    expect(await transactionById(paymentId)).not.toHaveProperty('loanId');
    await db.updateTransaction(paymentId, { type: 'income' });
    expect((await transactionById(paymentId)).type).toBe('income');
  });

  it('no toca los pagos de otros préstamos', async () => {
    const { account, loan } = await createLoan();
    const other = await db.addLoan({ name: 'Moto', totalInstallments: 6, paidInstallments: 1, monthlyPayment: 200_000, dueDay: 28, accountId: account });
    const otherPayment = await pay(other, account);

    await db.deleteLoan(loan);

    expect((await transactionById(otherPayment)).loanId).toBe(other);
    expect(await loanById(other)).toMatchObject({ paidInstallments: 2 });
  });

  it('un préstamo nuevo que recibe el mismo id en otro teléfono no pierde una cuota al borrar el pago viejo', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);
    await db.deleteLoan(loan);
    const exported = await db.exportData();

    db = await freshDatabase();
    await db.importData(exported);
    const newLoan = await db.addLoan({ name: 'Casa', totalInstallments: 24, paidInstallments: 4, monthlyPayment: 900_000, dueDay: 28, accountId: account, nextDueMonth: '2027-01' });
    await db.deleteTransaction(paymentId);

    expect(newLoan).toBe(loan);
    expect(await loanById(newLoan)).toMatchObject({ paidInstallments: 4, nextDueMonth: '2027-01' });
  });
});

describe('editar el pago de una cuota', () => {
  it('se le puede cambiar el monto y sigue vinculado', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);

    await db.updateTransaction(paymentId, { amount: 520_000 });

    expect((await transactionById(paymentId)).loanId).toBe(loan);
    expect((await accountById(account)).balance).toBe(4_480_000);
    expect((await loanById(loan)).paidInstallments).toBe(5);
  });

  it('no se puede convertir en ingreso ni en transferencia', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);

    await expect(db.updateTransaction(paymentId, { type: 'income' })).rejects.toThrow('no puede cambiar de tipo');

    expect((await transactionById(paymentId)).type).toBe('expense');
    expect((await accountById(account)).balance).toBe(4_500_000);
  });

  it('una edición no puede cambiarle ni quitarle el préstamo', async () => {
    const { account, loan } = await createLoan();
    const paymentId = await pay(loan, account);

    await db.updateTransaction(paymentId, { loanId: null, description: 'Otra cosa' });

    expect((await transactionById(paymentId)).loanId).toBe(loan);
  });

  it('una edición no convierte un gasto común en pago de cuota', async () => {
    const { account, loan } = await createLoan();
    const expenseId = await db.addTransaction({ type: 'expense', amount: 1000, accountId: account, date: TODAY });

    await db.updateTransaction(expenseId, { loanId: loan });
    await db.deleteTransaction(expenseId);

    expect((await loanById(loan)).paidInstallments).toBe(4);
  });
});

describe('datos de versiones anteriores', () => {
  // Backup como los de antes de la 1.4.0: pagos sin `loanId` y préstamo sin mes.
  const oldBackup = (payments, loanFields = {}) =>
    JSON.stringify({
      accounts: [{ id: 1, name: 'Banco', type: 'bank', balance: 1_000_000 }],
      categories: [],
      transactions: payments.map(([number, date], index) => ({
        id: index + 1,
        type: 'expense',
        amount: 500_000,
        description: `Cuota ${number}/12 - Auto`,
        accountId: 1,
        date,
        createdAt: `${date}T10:00:00-03:00`,
      })),
      loans: [{ id: 1, name: 'Auto', totalInstallments: 12, paidInstallments: 4, monthlyPayment: 500_000, dueDay: 28, accountId: 1, ...loanFields }],
      incomes: [],
      settings: [],
      version: '1.1.0',
    });

  it('al importar vincula los pagos por su descripción', async () => {
    await db.importData(oldBackup([[3, '2026-10-28'], [4, '2026-11-27']]));

    const transactions = await db.getTransactions();
    expect(transactions.map((transaction) => transaction.loanId)).toEqual([1, 1]);
  });

  it('con la cuota del mes pasado como último pago, la próxima vence este mes', async () => {
    await db.importData(oldBackup([[3, '2026-10-28'], [4, '2026-11-27']]));

    expect((await loanById(1)).nextDueMonth).toBe('2026-12');
  });

  it('con la cuota de este mes ya pagada, la próxima vence el mes que viene', async () => {
    await db.importData(oldBackup([[3, '2026-11-27'], [4, '2026-12-22']]));

    expect((await loanById(1)).nextDueMonth).toBe('2027-01');
  });

  it('después de importar, borrar un pago viejo devuelve la cuota', async () => {
    await db.importData(oldBackup([[3, '2026-10-28'], [4, '2026-11-27']]));

    await db.deleteTransaction(2);

    expect(await loanById(1)).toMatchObject({ paidInstallments: 3, nextDueMonth: '2026-11' });
    expect((await accountById(1)).balance).toBe(1_500_000);
  });

  it('la carga corre una sola vez: un mes corregido a mano no se vuelve a deducir', async () => {
    await db.importData(oldBackup([[4, '2026-11-27']]));
    await db.editLoan(1, { name: 'Auto', totalInstallments: 12, paidInstallments: 4, monthlyPayment: 500_000, dueDay: 28, accountId: 1, nextDueMonth: '2027-05' });

    await db.backfillLoanSchedule();

    expect((await loanById(1)).nextDueMonth).toBe('2027-05');
  });

  it('en el arranque completa una base que ya tenía préstamos', async () => {
    const { account, loan } = await createLoan();
    const database = await db.getDB();
    const stored = await database.get('loans', loan);
    await database.put('loans', { ...stored, nextDueMonth: undefined });
    await database.add('transactions', { type: 'expense', amount: 500_000, description: 'Cuota 4/12 - Auto', accountId: account, date: '2026-12-20' });

    await db.backfillLoanSchedule();

    expect((await loanById(loan)).nextDueMonth).toBe('2027-01');
    expect((await db.getTransactions())[0].loanId).toBe(loan);
  });

  it('un backup que pasó por una versión anterior, donde se pagó una cuota, se vuelve a deducir entero', async () => {
    // La versión anterior conserva la marca y el mes, pero al pagar la cuota 5
    // no vinculó el pago ni adelantó el vencimiento.
    const roundTrip = JSON.parse(oldBackup([[4, '2026-11-27'], [5, '2026-12-22']], { paidInstallments: 5, nextDueMonth: '2026-12' }));
    roundTrip.version = '1.2.0';
    roundTrip.settings = [{ key: 'loanScheduleBackfilled', value: true }];
    roundTrip.transactions[0].loanId = 1;

    await db.importData(JSON.stringify(roundTrip));

    expect((await db.getTransactions()).map((transaction) => transaction.loanId)).toEqual([1, 1]);
    expect((await loanById(1)).nextDueMonth).toBe('2027-01');
  });

  it('un pago vinculado a un préstamo que no está en el backup se importa como un gasto común', async () => {
    const dangling = JSON.parse(oldBackup([[4, '2026-11-27']]));
    dangling.version = '1.3.0';
    dangling.transactions[0] = { ...dangling.transactions[0], description: 'Cuota 4/12 - Otro', loanId: 9 };

    await db.importData(JSON.stringify(dangling));

    expect((await db.getTransactions())[0]).not.toHaveProperty('loanId');
  });

  it('dos cuotas pagadas el mismo día por adelantado no dejan el vencimiento un mes atrás', async () => {
    await db.importData(
      oldBackup([[1, '2026-09-28'], [2, '2026-10-28'], [3, '2026-11-28'], [4, '2026-12-01'], [5, '2026-12-01']], { paidInstallments: 5 }),
    );

    expect((await loanById(1)).nextDueMonth).toBe('2027-02');
  });

  it('un backup exportado por esta versión se importa sin volver a deducir nada', async () => {
    const { account, loan } = await createLoan({ nextDueMonth: '2027-06' });
    await db.backfillLoanSchedule();
    await pay(loan, account);
    const exported = await db.exportData();

    db = await freshDatabase();
    await db.importData(exported);

    expect(await loanById(loan)).toMatchObject({ paidInstallments: 5, nextDueMonth: '2027-07' });
    expect((await db.getTransactions())[0].loanId).toBe(loan);
  });
});
