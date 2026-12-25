import { describe, it, expect } from 'vitest';
import {
  LOANS_GROUP,
  MARKED,
  PENDING,
  REGISTERED,
  archiveMonth,
  budgetFor,
  groupColorOf,
  groupsOf,
  hasHistory,
  isActiveIn,
  isMonthlyPaymentMovement,
  markIn,
  monthRows,
  monthTotals,
  nameWords,
  nextOrder,
  normalizeName,
  paymentFields,
  paymentProblem,
  registerDefaults,
  rememberedAfter,
  remainingBudget,
  sanitizeBudgets,
  sanitizeGroupColors,
  sanitizePayment,
  unchangedBetween,
  withBudget,
  withExistingRemembered,
  withMark,
  withoutMark,
  withoutPaymentLink,
  withoutRememberedAccount,
  withoutRememberedCategory,
} from './monthlyPayments';

const TODAY = '2026-12-24';
const MONTH = '2026-12';

const payment = (fields = {}) => ({
  id: 1,
  name: 'ALQUILER',
  group: 'Techo',
  amount: 1500000,
  currency: 'PYG',
  order: 1,
  fromMonth: '2026-10',
  marks: [],
  remembered: null,
  ...fields,
});

// Movimiento que registra el pago `paymentId` en `paymentMonth`.
const movement = (paymentId, paymentMonth, fields = {}) => ({
  id: 100 + paymentId,
  type: 'expense',
  amount: 1500000,
  date: `${paymentMonth}-05`,
  monthlyPaymentId: paymentId,
  paymentMonth,
  ...fields,
});

const loan = (fields = {}) => ({
  id: 7,
  name: 'Auto',
  totalInstallments: 12,
  paidInstallments: 4,
  monthlyPayment: 500000,
  dueDay: 28,
  nextDueMonth: MONTH,
  currency: 'PYG',
  ...fields,
});

const rows = (data) => monthRows({ payments: [], loans: [], transactions: [], month: MONTH, today: TODAY, ...data });

describe('nombres para comparar', () => {
  it('ignora tildes, mayúsculas y espacios de más', () => {
    expect(normalizeName('  Jardín   de infantes ')).toBe('JARDIN DE INFANTES');
    expect(normalizeName(null)).toBe('');
  });

  it('las palabras de un nombre van sin signos ni emojis, sin repetir y sin las muy cortas', () => {
    expect(nameWords('🏠 Alquiler (casa) de la casa')).toEqual(['ALQUILER', 'CASA']);
    expect(nameWords('Luz y agua')).toEqual(['LUZ', 'AGUA']);
    expect(nameWords('Señal-TV 2')).toEqual(['SENAL']);
    expect(nameWords(null)).toEqual([]);
  });
});

describe('vínculo entre un movimiento y su pago', () => {
  it('lo es solo con un id entero y un mes válido', () => {
    expect(isMonthlyPaymentMovement(movement(1, MONTH))).toBe(true);
    expect(isMonthlyPaymentMovement({ monthlyPaymentId: 1 })).toBe(false);
    expect(isMonthlyPaymentMovement({ monthlyPaymentId: '1', paymentMonth: MONTH })).toBe(false);
    expect(isMonthlyPaymentMovement({ monthlyPaymentId: 1, paymentMonth: '2026-13' })).toBe(false);
  });

  it('quitar el vínculo deja el resto del movimiento igual y no toca el original', () => {
    const linked = movement(1, MONTH);
    expect(withoutPaymentLink(linked)).toEqual({ id: 101, type: 'expense', amount: 1500000, date: '2026-12-05' });
    expect(linked.monthlyPaymentId).toBe(1);
  });
});

describe('marcas ("solo marcar")', () => {
  it('marcar guarda el mes y el monto, en orden, sin tocar el pago original', () => {
    const original = payment({ marks: [{ month: '2026-12', amount: 100 }] });
    const marked = withMark(original, '2026-11', 90);
    expect(marked.marks).toEqual([{ month: '2026-11', amount: 90 }, { month: '2026-12', amount: 100 }]);
    expect(original.marks).toHaveLength(1);
  });

  it('marcar dos veces el mismo mes reemplaza la marca', () => {
    expect(withMark(withMark(payment(), MONTH, 100), MONTH, 200).marks).toEqual([{ month: MONTH, amount: 200 }]);
  });

  it('desmarcar quita solo ese mes', () => {
    const marked = withMark(withMark(payment(), '2026-11', 90), MONTH, 100);
    expect(withoutMark(marked, MONTH).marks).toEqual([{ month: '2026-11', amount: 90 }]);
    expect(markIn(marked, MONTH)).toEqual({ month: MONTH, amount: 100 });
    expect(markIn(payment({ marks: undefined }), MONTH)).toBeNull();
  });
});

describe('en qué meses aparece un pago', () => {
  it('desde el mes en que se creó', () => {
    expect(isActiveIn(payment({ fromMonth: '2026-12' }), '2026-11')).toBe(false);
    expect(isActiveIn(payment({ fromMonth: '2026-12' }), '2026-12')).toBe(true);
    expect(isActiveIn(payment({ fromMonth: undefined }), '2020-01')).toBe(true);
  });

  it('hasta el mes anterior al que se quitó', () => {
    const archived = payment({ archivedFrom: '2027-01' });
    expect(isActiveIn(archived, '2026-12')).toBe(true);
    expect(isActiveIn(archived, '2027-01')).toBe(false);
  });

  it('tiene historial si se marcó o se registró alguna vez', () => {
    expect(hasHistory(payment(), [])).toBe(false);
    expect(hasHistory(payment({ marks: [{ month: MONTH, amount: 1 }] }), [])).toBe(true);
    expect(hasHistory(payment(), [movement(1, '2026-11')])).toBe(true);
    expect(hasHistory(payment(), [movement(2, '2026-11')])).toBe(false);
  });

  it('sin hacer este mes, se quita desde este mes', () => {
    expect(archiveMonth(payment(), [movement(1, '2026-11')], MONTH)).toBe(MONTH);
    expect(archiveMonth(payment(), [], MONTH)).toBe(MONTH);
  });

  it('hecho este mes, se quita desde el siguiente: este mes no cambia', () => {
    expect(archiveMonth(payment(), [movement(1, MONTH)], MONTH)).toBe('2027-01');
    expect(archiveMonth(payment({ marks: [{ month: MONTH, amount: 1 }] }), [], MONTH)).toBe('2027-01');
  });

  it('hecho por adelantado en un mes posterior, se quita después de ese mes', () => {
    expect(archiveMonth(payment(), [movement(1, '2027-02')], MONTH)).toBe('2027-03');
  });

  it('un pago nuevo va después de todos', () => {
    expect(nextOrder([])).toBe(1);
    expect(nextOrder([payment({ order: 3 }), payment({ order: 9 }), payment({ order: undefined })])).toBe(10);
  });

  it('lista los grupos sin repetir y en orden', () => {
    const list = [payment({ group: 'Servicios' }), payment({ group: 'Despensa' }), payment({ group: 'Servicios' }), payment({ group: '' })];
    expect(groupsOf(list)).toEqual(['Despensa', 'Servicios']);
  });
});

describe('campos de un pago', () => {
  it('recorta los textos y deja el monto vacío o cero como variable', () => {
    expect(paymentFields({ name: '  Luz   del  mes ', group: ' Servicios ', amount: 0 })).toEqual({
      name: 'Luz del mes',
      group: 'Servicios',
      amount: null,
    });
    expect(paymentFields({ name: 'Agua', group: '', amount: 47000 }).amount).toBe(47000);
    expect(paymentFields({ name: 'Agua', amount: -5 }).amount).toBeNull();
    expect(paymentFields({ name: 'Agua', amount: 12.5 }).amount).toBeNull();
    expect(paymentFields({ name: 'Agua', amount: 1e30 }).amount).toBeNull();
  });

  it('limita el largo del nombre y del grupo', () => {
    const fields = paymentFields({ name: 'a'.repeat(200), group: 'b'.repeat(200), amount: null });
    expect(fields.name).toHaveLength(60);
    expect(fields.group).toHaveLength(30);
  });

  it('sin nombre no se puede guardar', () => {
    expect(paymentProblem({ name: '   ', amount: 100 })).toBe('Escribe un nombre para el pago');
    expect(paymentProblem({ name: 'Agua', amount: null })).toBeNull();
  });
});

describe('lo recordado del último registro', () => {
  const accounts = [
    { id: 1, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 1, name: 'Alquiler' }] },
    { id: 2, name: 'Billetera', currency: 'PYG', subaccounts: [] },
    { id: 3, name: 'Dólares', currency: 'USD', subaccounts: [] },
  ];
  const categories = [{ id: 5, name: 'Alquiler', type: 'expense' }, { id: 6, name: 'Sueldo', type: 'income' }];

  it('sin nada recordado propone un gasto sin cuenta ni categoría', () => {
    expect(registerDefaults(payment(), accounts, categories)).toEqual({
      type: 'expense',
      accountId: null,
      subaccountId: null,
      toAccountId: null,
      toSubaccountId: null,
      categoryId: null,
    });
  });

  it('propone lo que se usó la última vez', () => {
    const remembered = { type: 'expense', accountId: 1, subaccountId: 1, categoryId: 5 };
    expect(registerDefaults(payment({ remembered }), accounts, categories)).toMatchObject({
      type: 'expense',
      accountId: 1,
      subaccountId: 1,
      categoryId: 5,
    });
  });

  it('descarta la cuenta borrada, la de otra moneda, la subdivisión borrada y la categoría que no es de gasto', () => {
    const gone = { type: 'transfer', accountId: 9, subaccountId: 1, toAccountId: 3, toSubaccountId: null, categoryId: 6 };
    expect(registerDefaults(payment({ remembered: gone }), accounts, categories)).toEqual({
      type: 'transfer',
      accountId: null,
      subaccountId: null,
      toAccountId: null,
      toSubaccountId: null,
      categoryId: null,
    });
    const noSubaccount = { type: 'expense', accountId: 1, subaccountId: 8 };
    expect(registerDefaults(payment({ remembered: noSubaccount }), accounts, categories)).toMatchObject({
      accountId: 1,
      subaccountId: null,
    });
  });

  it('un pago en dólares solo propone cuentas en dólares', () => {
    const remembered = { type: 'expense', accountId: 3 };
    expect(registerDefaults(payment({ currency: 'USD', remembered }), accounts, categories).accountId).toBe(3);
    expect(registerDefaults(payment({ currency: 'USD', remembered: { accountId: 1 } }), accounts, categories).accountId).toBeNull();
  });

  it('después de un gasto recuerda cuenta, subdivisión y categoría, y conserva el destino anterior', () => {
    const before = payment({ remembered: { type: 'transfer', accountId: 2, toAccountId: 1, toSubaccountId: 1 } });
    const expense = { type: 'expense', accountId: 1, subaccountId: 1, categoryId: 5 };
    expect(rememberedAfter(before, expense)).toEqual({
      type: 'expense',
      accountId: 1,
      subaccountId: 1,
      categoryId: 5,
      toAccountId: 1,
      toSubaccountId: 1,
    });
  });

  it('lo recordado tiene siempre la misma forma, también la primera vez', () => {
    expect(rememberedAfter(payment(), { type: 'expense', accountId: 2 })).toEqual({
      type: 'expense',
      accountId: 2,
      subaccountId: null,
      toAccountId: null,
      toSubaccountId: null,
      categoryId: null,
    });
  });

  it('al importar se queda solo con lo que existe, sin mirar moneda ni tipo', () => {
    const remembered = { type: 'transfer', accountId: 3, subaccountId: 4, toAccountId: 1, toSubaccountId: 1, categoryId: 6 };
    expect(withExistingRemembered(payment({ remembered }), accounts, categories).remembered).toEqual({
      type: 'transfer',
      accountId: 3,
      subaccountId: null,
      toAccountId: 1,
      toSubaccountId: 1,
      categoryId: 6,
    });
    expect(withExistingRemembered(payment(), accounts, categories)).toEqual(payment());
  });

  it('al borrarse una categoría, la olvida', () => {
    const remembered = { type: 'expense', accountId: 1, subaccountId: 1, categoryId: 5 };
    expect(withoutRememberedCategory(payment({ remembered }), 5).remembered).toEqual({ ...remembered, categoryId: null });
    const untouched = payment({ remembered });
    expect(withoutRememberedCategory(untouched, 6)).toBe(untouched);
    expect(withoutRememberedCategory(payment(), 5)).toEqual(payment());
  });

  it('después de una transferencia recuerda origen y destino, y conserva la categoría anterior', () => {
    const before = payment({ remembered: { type: 'expense', accountId: 1, subaccountId: 1, categoryId: 5 } });
    const transfer = { type: 'transfer', fromAccountId: 2, fromSubaccountId: null, toAccountId: 1, toSubaccountId: 1 };
    expect(rememberedAfter(before, transfer)).toEqual({
      type: 'transfer',
      accountId: 2,
      subaccountId: null,
      toAccountId: 1,
      toSubaccountId: 1,
      categoryId: 5,
    });
  });

  it('al borrarse una cuenta, la olvida con su subdivisión, en origen y en destino', () => {
    const remembered = { type: 'transfer', accountId: 1, subaccountId: 1, toAccountId: 2, toSubaccountId: null, categoryId: 5 };
    expect(withoutRememberedAccount(payment({ remembered }), 1).remembered).toEqual({
      ...remembered,
      accountId: null,
      subaccountId: null,
    });
    expect(withoutRememberedAccount(payment({ remembered }), 2).remembered.toAccountId).toBeNull();
  });

  it('al borrarse una subdivisión, olvida solo esa subdivisión', () => {
    const remembered = { type: 'expense', accountId: 1, subaccountId: 1, categoryId: 5 };
    expect(withoutRememberedAccount(payment({ remembered }), 1, 1).remembered).toEqual({ ...remembered, subaccountId: null });
    const untouched = payment({ remembered });
    expect(withoutRememberedAccount(untouched, 1, 2)).toBe(untouched);
    expect(withoutRememberedAccount(untouched, 4)).toBe(untouched);
    expect(withoutRememberedAccount(payment(), 1)).toEqual(payment());
  });
});

describe('lo que entra desde un backup', () => {
  it('un pago bien formado queda igual', () => {
    const stored = payment({ id: 4, createdAt: '2026-12-01T10:00:00-03:00', archivedFrom: '2027-03', marks: [{ month: MONTH, amount: 5 }] });
    expect(sanitizePayment(stored)).toEqual(stored);
  });

  it('un pago sin nombre recibe uno, y lo que no tiene forma se descarta', () => {
    expect(sanitizePayment({ name: null, amount: '12', order: null, marks: 'x', remembered: [], fromMonth: 5 })).toEqual({
      name: 'Pago',
      group: '',
      amount: null,
      order: 0,
      marks: [],
      remembered: null,
    });
  });

  it('los colores de grupo y los presupuestos solo conservan lo válido', () => {
    expect(sanitizeGroupColors({ ' Casa ': '#aabbcc', X: 'red', '': '#000000' })).toEqual({ Casa: '#aabbcc' });
    expect(sanitizeGroupColors('x')).toEqual({});
    expect(sanitizeBudgets([{ month: '2026-12', amount: 5, extra: 1 }, { month: '2026-11', amount: 3 }, { month: 'x' }])).toEqual([
      { month: '2026-11', amount: 3 },
      { month: '2026-12', amount: 5 },
    ]);
    expect(sanitizeBudgets(null)).toEqual([]);
  });

  it('una marca con un monto que no es un entero seguro queda en cero', () => {
    const marks = [{ month: '2026-11', amount: 1e308 }, { month: '2026-12', amount: 10.5 }, { month: '2027-01', amount: 7 }];
    expect(sanitizePayment({ name: 'AGUA', marks }).marks.map((mark) => mark.amount)).toEqual([0, 0, 7]);
  });

  it('el color de un grupo sale solo de lo guardado, nunca de lo que un objeto trae heredado', () => {
    const colors = { Casa: '#aabbcc' };
    expect(groupColorOf(colors, 'Casa')).toBe('#aabbcc');
    expect(groupColorOf(colors, 'Otro')).toBeNull();
    for (const inherited of ['constructor', 'valueOf', 'toString', 'hasOwnProperty', '__proto__']) {
      expect(groupColorOf(colors, inherited)).toBeNull();
    }
    expect(groupColorOf(null, 'Casa')).toBeNull();
  });
});

describe('qué sigue siendo lo mismo después de una importación', () => {
  const before = {
    accounts: [
      { id: 1, name: 'Banco', subaccounts: [{ id: 1, name: 'Alquiler' }, { id: 2, name: 'Luz' }] },
      { id: 2, name: 'Billetera' },
    ],
    categories: [{ id: 5, name: 'Techo' }, { id: 6, name: 'Comida' }],
  };

  it('conserva lo que tiene el mismo id y el mismo nombre', () => {
    const after = {
      accounts: [{ id: 1, name: 'banco', subaccounts: [{ id: 1, name: 'ALQUILER' }, { id: 2, name: 'Agua' }, { id: 3, name: 'Luz' }] }],
      categories: [{ id: 5, name: 'Techo' }],
    };
    expect(unchangedBetween(before, after)).toEqual({
      accounts: [{ id: 1, name: 'banco', subaccounts: [{ id: 1, name: 'ALQUILER' }] }],
      categories: [{ id: 5, name: 'Techo' }],
    });
  });

  it('un id que ahora es otra cuenta u otra categoría no cuenta', () => {
    const after = {
      accounts: [{ id: 1, name: 'Tarjeta', subaccounts: [{ id: 1, name: 'Alquiler' }] }, { id: 3, name: 'Billetera' }],
      categories: [{ id: 5, name: 'Comida' }, { id: 7, name: 'Techo' }],
    };
    expect(unchangedBetween(before, after)).toEqual({ accounts: [], categories: [] });
  });

  it('tolera listas que faltan', () => {
    expect(unchangedBetween({}, {})).toEqual({ accounts: [], categories: [] });
    expect(unchangedBetween({}, before)).toEqual({ accounts: [], categories: [] });
  });
});

describe('filas de un mes: los pagos', () => {
  it('un pago sin movimiento ni marca está pendiente, con su monto previsto', () => {
    expect(rows({ payments: [payment()] })).toEqual([
      {
        key: 'payment-1',
        kind: 'payment',
        payment: payment(),
        name: 'ALQUILER',
        group: 'Techo',
        currency: 'PYG',
        amount: 1500000,
        status: PENDING,
        paidAmount: 0,
        transaction: null,
      },
    ]);
  });

  it('con su movimiento está registrado por el monto del movimiento, no por el previsto', () => {
    const paid = movement(1, MONTH, { amount: 1480000 });
    const [row] = rows({ payments: [payment()], transactions: [paid] });
    expect(row).toMatchObject({ status: REGISTERED, paidAmount: 1480000, amount: 1500000, transaction: paid });
  });

  it('cuenta para el mes del pago, no para el de la fecha del movimiento', () => {
    const paidLate = movement(1, '2026-11', { date: '2026-12-02' });
    expect(rows({ payments: [payment()], transactions: [paidLate] })[0].status).toBe(PENDING);
    expect(rows({ payments: [payment()], transactions: [paidLate], month: '2026-11' })[0].status).toBe(REGISTERED);
  });

  it('solo marcado: hecho por el monto de la marca y sin movimiento', () => {
    const marked = payment({ marks: [{ month: MONTH, amount: 900000 }] });
    expect(rows({ payments: [marked] })[0]).toMatchObject({ status: MARKED, paidAmount: 900000, transaction: null });
  });

  it('si además de la marca hay un movimiento, vale el movimiento', () => {
    const marked = payment({ marks: [{ month: MONTH, amount: 900000 }] });
    const [row] = rows({ payments: [marked], transactions: [movement(1, MONTH)] });
    expect(row).toMatchObject({ status: REGISTERED, paidAmount: 1500000 });
  });

  it('un pago variable no tiene monto previsto', () => {
    expect(rows({ payments: [payment({ amount: null })] })[0].amount).toBeNull();
  });

  it('respeta el orden y deja afuera los que no corresponden a ese mes', () => {
    const list = [
      payment({ id: 1, name: 'C', order: 3 }),
      payment({ id: 2, name: 'A', order: 1 }),
      payment({ id: 3, name: 'NUEVO', order: 2, fromMonth: '2027-01' }),
      payment({ id: 4, name: 'B', order: 2 }),
      payment({ id: 5, name: 'VIEJO', order: 0, archivedFrom: '2026-12' }),
    ];
    expect(rows({ payments: list }).map((row) => row.name)).toEqual(['A', 'B', 'C']);
    expect(list.map((item) => item.id)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('filas de un mes: las cuotas de los préstamos', () => {
  it('la cuota que vence este mes aparece pendiente, con su vencimiento', () => {
    expect(rows({ loans: [loan()] })).toEqual([
      {
        key: 'loan-7-due',
        kind: 'loan',
        loan: loan(),
        name: 'Auto',
        group: LOANS_GROUP,
        currency: 'PYG',
        amount: 500000,
        status: PENDING,
        paidAmount: 0,
        transaction: null,
        installment: 5,
        dueDate: '2026-12-28',
        daysLeft: 4,
        isForecast: false,
      },
    ]);
  });

  it('en un mes futuro muestra la cuota que tocará ese mes, como previsión', () => {
    const [row] = rows({ loans: [loan()], month: '2027-02' });
    expect(row).toMatchObject({
      status: PENDING,
      installment: 7,
      dueDate: '2027-02-28',
      daysLeft: null,
      isForecast: true,
    });
  });

  it('la previsión de un préstamo atrasado cuenta también las cuotas que debe', () => {
    const [row] = rows({ loans: [loan({ nextDueMonth: '2026-11' })], month: '2027-01' });
    expect(row).toMatchObject({ installment: 7, dueDate: '2027-01-28', isForecast: true });
  });

  it('en un mes pasado no hay cuotas pendientes: solo lo que se pagó', () => {
    const paid = { id: 50, type: 'expense', amount: 500000, date: '2026-11-10', loanId: 7 };
    const late = loan({ nextDueMonth: '2026-11' });
    expect(rows({ loans: [late], month: '2026-11' })).toEqual([]);
    expect(rows({ loans: [late], transactions: [paid], month: '2026-11' }).map((row) => row.status)).toEqual([REGISTERED]);
  });

  it('una cuota atrasada sigue pendiente en el mes actual', () => {
    const [row] = rows({ loans: [loan({ nextDueMonth: '2026-11' })] });
    expect(row).toMatchObject({ status: PENDING, dueDate: '2026-11-28', daysLeft: -26 });
  });

  it('si la próxima vence el mes que viene, este mes no hay nada pendiente', () => {
    expect(rows({ loans: [loan({ nextDueMonth: '2027-01' })] })).toEqual([]);
    expect(rows({ loans: [loan({ nextDueMonth: '2027-01' })], month: '2027-01' })).toHaveLength(1);
  });

  it('la cuota pagada este mes aparece hecha, por la fecha del pago', () => {
    const paid = { id: 50, type: 'expense', amount: 500000, date: '2026-12-10', loanId: 7 };
    const result = rows({ loans: [loan({ paidInstallments: 5, nextDueMonth: '2027-01' })], transactions: [paid] });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ key: 'loan-7-paid-50', status: REGISTERED, paidAmount: 500000, transaction: paid });
  });

  it('poniéndose al día: una pagada este mes y la siguiente todavía pendiente', () => {
    const paid = { id: 50, type: 'expense', amount: 500000, date: '2026-12-03', loanId: 7 };
    const result = rows({ loans: [loan({ paidInstallments: 4, nextDueMonth: MONTH })], transactions: [paid] });
    expect(result.map((row) => row.status)).toEqual([REGISTERED, PENDING]);
  });

  it('la última cuota sigue a la vista en el mes en que se pagó', () => {
    const paid = { id: 50, type: 'expense', amount: 500000, date: '2026-12-10', loanId: 7 };
    const finished = loan({ paidInstallments: 12, nextDueMonth: '2027-01' });
    expect(rows({ loans: [finished], transactions: [paid] }).map((row) => row.status)).toEqual([REGISTERED]);
    expect(rows({ loans: [finished], transactions: [paid], month: '2027-01' })).toEqual([]);
  });

  it('en un mes futuro, la cuota aparece solo mientras al préstamo le queden cuotas', () => {
    const lastTwo = loan({ paidInstallments: 10, nextDueMonth: MONTH });
    expect(rows({ loans: [lastTwo], month: '2027-01' })).toHaveLength(1);
    expect(rows({ loans: [lastTwo], month: '2027-02' })).toEqual([]);
  });

  it('los pagos de otro préstamo o de otro mes no cuentan', () => {
    const other = { id: 51, type: 'expense', amount: 1, date: '2026-12-10', loanId: 8 };
    const older = { id: 52, type: 'expense', amount: 1, date: '2026-11-10', loanId: 7 };
    expect(rows({ loans: [loan({ nextDueMonth: '2027-01' })], transactions: [other, older] })).toEqual([]);
  });

  it('los pagos van antes que las cuotas de los préstamos', () => {
    const result = rows({ payments: [payment()], loans: [loan()] });
    expect(result.map((row) => row.kind)).toEqual(['payment', 'loan']);
  });
});

describe('resumen del mes', () => {
  it('cuenta los hechos y suma lo pagado y lo pendiente por moneda', () => {
    const list = [
      payment({ id: 1, amount: 1500000 }),
      payment({ id: 2, name: 'LUZ', amount: null, order: 2 }),
      payment({ id: 3, name: 'AGUA', amount: 47000, order: 3, marks: [{ month: MONTH, amount: 47000 }] }),
      payment({ id: 4, name: 'STREAMING', amount: 1299, currency: 'USD', order: 4 }),
    ];
    const transactions = [movement(1, MONTH, { amount: 1480000 })];
    const totals = monthTotals(rows({ payments: list, loans: [loan()], transactions }));
    expect(totals).toEqual({
      totalCount: 5,
      paidCount: 2,
      paidByCurrency: { PYG: 1527000 },
      pendingByCurrency: { PYG: 500000, USD: 1299 },
      hasVariablePending: true,
    });
  });

  it('sin filas todo es cero', () => {
    expect(monthTotals([])).toEqual({
      totalCount: 0,
      paidCount: 0,
      paidByCurrency: { PYG: 0 },
      pendingByCurrency: { PYG: 0 },
      hasVariablePending: false,
    });
  });
});

describe('disponible inicial', () => {
  const budgets = [{ month: '2026-10', amount: 18000000 }, { month: '2026-12', amount: 20000000 }];

  it('vale el último definido hasta ese mes', () => {
    expect(budgetFor(budgets, '2026-10')).toBe(18000000);
    expect(budgetFor(budgets, '2026-11')).toBe(18000000);
    expect(budgetFor(budgets, '2026-12')).toBe(20000000);
    expect(budgetFor(budgets, '2027-06')).toBe(20000000);
  });

  it('para un mes anterior al primero definido no hay, y sin ninguno tampoco', () => {
    expect(budgetFor(budgets, '2026-01')).toBeNull();
    expect(budgetFor([], MONTH)).toBeNull();
    expect(budgetFor(undefined, MONTH)).toBeNull();
  });

  it('cambiar el único definido no le pone disponible a los meses anteriores', () => {
    const only = withBudget(withBudget([], MONTH, 500), MONTH, 700);
    expect(budgetFor(only, MONTH)).toBe(700);
    expect(budgetFor(only, '2026-11')).toBeNull();
  });

  it('dejarlo sin definir en un mes vale desde ese mes, sin tocar los anteriores', () => {
    const cleared = withBudget(budgets, '2026-11', null);
    expect(budgetFor(cleared, '2026-10')).toBe(18000000);
    expect(budgetFor(cleared, '2026-11')).toBeNull();
    expect(budgetFor(cleared, '2026-12')).toBe(20000000);
    expect(sanitizeBudgets(cleared)).toEqual(cleared);
  });

  it('no acepta montos que no sean enteros seguros', () => {
    expect(budgetFor([{ month: MONTH, amount: 1e308 }], MONTH)).toBeNull();
    expect(budgetFor([{ month: MONTH, amount: 10.5 }], MONTH)).toBeNull();
  });

  it('ignora entradas que no sean un mes con un monto', () => {
    expect(budgetFor([{ month: 'x', amount: 5 }, { month: MONTH, amount: 'mucho' }, null], MONTH)).toBeNull();
  });

  it('definirlo en un mes no cambia los meses anteriores', () => {
    const updated = withBudget(budgets, '2026-11', 19000000);
    expect(updated).toEqual([
      { month: '2026-10', amount: 18000000 },
      { month: '2026-11', amount: 19000000 },
      { month: '2026-12', amount: 20000000 },
    ]);
    expect(budgetFor(updated, '2026-10')).toBe(18000000);
    expect(budgets).toHaveLength(2);
  });

  it('volver a definirlo en el mismo mes lo reemplaza', () => {
    expect(withBudget(budgets, '2026-12', 1)).toEqual([{ month: '2026-10', amount: 18000000 }, { month: '2026-12', amount: 1 }]);
  });

  it('el restante descuenta solo lo pagado en guaraníes', () => {
    const totals = { paidByCurrency: { PYG: 17000000, USD: 1299 } };
    expect(remainingBudget(20000000, totals)).toBe(3000000);
    expect(remainingBudget(10000000, totals)).toBe(-7000000);
    expect(remainingBudget(null, totals)).toBeNull();
  });
});
