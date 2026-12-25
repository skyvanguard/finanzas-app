import { describe, it, expect } from 'vitest';
import {
  addMonths,
  assumedNextDueMonth,
  daysUntilDue,
  dueDateIn,
  endMonthOf,
  inferNextDueMonth,
  isLoanPayment,
  isMonth,
  linkLoanPayments,
  monthOf,
  nextDueDateOf,
  nextDueMonthOf,
  paymentDescription,
} from './loanSchedule';

const TODAY = '2026-12-24';
const loan = (fields = {}) => ({
  id: 1,
  name: 'Auto',
  totalInstallments: 12,
  paidInstallments: 4,
  monthlyPayment: 500000,
  dueDay: 28,
  ...fields,
});

describe('meses', () => {
  it('isMonth acepta solo YYYY-MM con un mes real', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-00')).toBe(false);
    expect(isMonth('2026-1')).toBe(false);
    expect(isMonth('0026-12')).toBe(false);
    expect(isMonth('2026-12-24')).toBe(false);
    expect(isMonth(202612)).toBe(false);
    expect(isMonth(undefined)).toBe(false);
  });

  it('addMonths cruza de año hacia adelante y hacia atrás', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2027-01', -1)).toBe('2026-12');
    expect(addMonths('2026-06', 0)).toBe('2026-06');
    expect(addMonths('2026-03', 22)).toBe('2028-01');
    expect(addMonths('2026-03', -15)).toBe('2024-12');
  });

  it('monthOf toma el mes de un día', () => {
    expect(monthOf('2026-12-24')).toBe('2026-12');
  });

  it('un vencimiento el 31 cae el último día en los meses cortos', () => {
    expect(dueDateIn('2026-12', 31)).toBe('2026-12-31');
    expect(dueDateIn('2027-02', 31)).toBe('2027-02-28');
    expect(dueDateIn('2028-02', 30)).toBe('2028-02-29');
    expect(dueDateIn('2027-04', 31)).toBe('2027-04-30');
  });

  it('un día de vencimiento inválido se toma como el 1', () => {
    expect(dueDateIn('2026-12', undefined)).toBe('2026-12-01');
    expect(dueDateIn('2026-12', 0)).toBe('2026-12-01');
    expect(dueDateIn('2026-12', 'abc')).toBe('2026-12-01');
  });
});

describe('mes de la próxima cuota', () => {
  it('usa el guardado en el préstamo', () => {
    expect(nextDueMonthOf(loan({ nextDueMonth: '2027-03' }), TODAY)).toBe('2027-03');
  });

  it('sin mes guardado supone este mes si el día no pasó, y el siguiente si pasó', () => {
    expect(assumedNextDueMonth(28, TODAY)).toBe('2026-12');
    expect(assumedNextDueMonth(24, TODAY)).toBe('2026-12');
    expect(assumedNextDueMonth(20, TODAY)).toBe('2027-01');
    expect(nextDueMonthOf(loan({ dueDay: 20 }), TODAY)).toBe('2027-01');
  });

  it('un mes guardado inválido se ignora', () => {
    expect(nextDueMonthOf(loan({ nextDueMonth: 'ayer' }), TODAY)).toBe('2026-12');
  });

  it('nextDueDateOf da el día exacto', () => {
    expect(nextDueDateOf(loan({ nextDueMonth: '2027-02', dueDay: 31 }), TODAY)).toBe('2027-02-28');
  });
});

describe('días hasta el vencimiento', () => {
  it('cuenta los días hasta la cuota de este mes', () => {
    expect(daysUntilDue(loan({ nextDueMonth: '2026-12' }), TODAY)).toBe(4);
  });

  it('0 el día del vencimiento', () => {
    expect(daysUntilDue(loan({ nextDueMonth: '2026-12', dueDay: 24 }), TODAY)).toBe(0);
  });

  it('con la cuota del mes ya pagada apunta al mes siguiente', () => {
    expect(daysUntilDue(loan({ nextDueMonth: '2027-01' }), TODAY)).toBe(35);
  });

  it('una cuota vencida da días negativos en vez de saltar al mes siguiente', () => {
    expect(daysUntilDue(loan({ nextDueMonth: '2026-12', dueDay: 20 }), TODAY)).toBe(-4);
    expect(daysUntilDue(loan({ nextDueMonth: '2026-11', dueDay: 28 }), TODAY)).toBe(-26);
  });
});

describe('días hasta el vencimiento sin mes guardado (como antes de guardarlo)', () => {
  const unscheduled = (dueDay) => ({ dueDay });

  it('cuenta hasta el vencimiento de este mes o, si ya pasó, del siguiente', () => {
    expect(daysUntilDue(unscheduled(28), '2026-11-28')).toBe(0);
    expect(daysUntilDue(unscheduled(30), '2026-11-28')).toBe(2);
    expect(daysUntilDue(unscheduled(5), '2026-11-28')).toBe(7);
    expect(daysUntilDue(unscheduled('5'), '2026-11-28')).toBe(7);
  });

  it('un vencimiento el 29, 30 o 31 cae el último día en los meses cortos', () => {
    expect(daysUntilDue(unscheduled(31), '2026-11-28')).toBe(2);
    expect(daysUntilDue(unscheduled(30), '2026-02-10')).toBe(18);
    // Pasó el 30 de enero: el próximo es el 28 de febrero.
    expect(daysUntilDue(unscheduled(30), '2026-01-31')).toBe(28);
  });
});

describe('mes en que termina', () => {
  it('con una cuota pendiente termina el mes de esa cuota', () => {
    expect(endMonthOf(loan({ paidInstallments: 11, nextDueMonth: '2026-12' }), TODAY)).toBe('2026-12');
  });

  it('suma un mes por cada cuota que queda después de la próxima', () => {
    expect(endMonthOf(loan({ paidInstallments: 4, nextDueMonth: '2026-12' }), TODAY)).toBe('2027-07');
  });

  it('un préstamo ya pagado no pasa del mes guardado', () => {
    expect(endMonthOf(loan({ paidInstallments: 12, nextDueMonth: '2026-12' }), TODAY)).toBe('2026-12');
  });
});

describe('vincular pagos viejos con su préstamo', () => {
  const payment = (id, number, fields = {}) => ({
    id,
    type: 'expense',
    amount: 500000,
    description: `Cuota ${number}/12 - Auto`,
    date: `2026-${String(number).padStart(2, '0')}-28`,
    ...fields,
  });

  it('la descripción de un pago nuevo lleva la cuota que se paga', () => {
    expect(paymentDescription(loan())).toBe('Cuota 5/12 - Auto');
  });

  it('reconoce los pagos por la descripción y les pone el préstamo', () => {
    const linked = linkLoanPayments([payment(10, 1), payment(11, 2), { id: 12, type: 'expense', description: 'Super' }], [loan()]);

    expect(linked.map((transaction) => [transaction.id, transaction.loanId])).toEqual([
      [11, 1],
      [10, 1],
    ]);
  });

  it('no toca los que ya están vinculados, ni ingresos, ni otra moneda, ni otro total de cuotas', () => {
    const transactions = [
      payment(10, 1, { loanId: 7 }),
      payment(11, 2, { type: 'income' }),
      payment(12, 3, { currency: 'USD' }),
      payment(13, 4, { description: 'Cuota 4/24 - Auto' }),
      payment(14, 5, { description: 'cuota 5/12 - Auto' }),
    ];

    expect(linkLoanPayments(transactions, [loan()])).toEqual([]);
  });

  it('un gasto que registra un pago del mes no se toma por una cuota, se llame como se llame', () => {
    const monthlyPayment = payment(10, 1, { monthlyPaymentId: 3, paymentMonth: '2026-01' });

    expect(linkLoanPayments([monthlyPayment], [loan()])).toEqual([]);
  });

  it('con dos préstamos iguales no adivina cuál es', () => {
    const loans = [loan({ id: 1 }), loan({ id: 2 })];

    expect(linkLoanPayments([payment(10, 1)], loans)).toEqual([]);
  });

  it('un nombre con guiones se reconoce entero', () => {
    const named = loan({ name: 'Casa - Banco Demo' });

    const linked = linkLoanPayments([payment(10, 1, { description: 'Cuota 1/12 - Casa - Banco Demo' })], [named]);

    expect(linked).toHaveLength(1);
  });

  it('nunca vincula más pagos que cuotas pagadas: se queda con los más recientes', () => {
    const transactions = [payment(10, 1), payment(11, 2), payment(12, 3)];

    const linked = linkLoanPayments(transactions, [loan({ paidInstallments: 2 })]);

    expect(linked.map((transaction) => transaction.id)).toEqual([12, 11]);
  });

  it('no cambia los movimientos que recibe', () => {
    const original = payment(10, 1);

    linkLoanPayments([original], [loan()]);

    expect(original).not.toHaveProperty('loanId');
  });

  it('isLoanPayment exige un id entero', () => {
    expect(isLoanPayment({ loanId: 3 })).toBe(true);
    expect(isLoanPayment({ loanId: null })).toBe(false);
    expect(isLoanPayment({ loanId: '3' })).toBe(false);
    expect(isLoanPayment({})).toBe(false);
  });

  it('no vincula un pago cargado antes de que el préstamo existiera: era de otro con el mismo nombre', () => {
    const recent = loan({ createdAt: '2026-12-01T10:00:00-03:00' });
    const transactions = [
      payment(10, 1, { createdAt: '2025-01-28T09:00:00-03:00' }),
      payment(11, 2, { createdAt: '2026-12-20T09:00:00-03:00' }),
    ];

    expect(linkLoanPayments(transactions, [recent]).map((transaction) => transaction.id)).toEqual([11]);
  });

  it('si falta alguna de las dos fechas de carga, vincula igual', () => {
    const recent = loan({ createdAt: '2026-12-01T10:00:00-03:00' });

    expect(linkLoanPayments([payment(10, 1)], [recent])).toHaveLength(1);
    expect(linkLoanPayments([payment(10, 1, { createdAt: '2025-01-28T09:00:00-03:00' })], [loan()])).toHaveLength(1);
  });
});

describe('deducir la próxima cuota de un préstamo viejo', () => {
  // Pago de la cuota `number`, hecho el día `date`.
  const paid = (number, date, fields = {}) => ({
    type: 'expense',
    description: `Cuota ${number}/12 - Auto`,
    date,
    loanId: 1,
    ...fields,
  });

  it('sin pagos registrados supone lo mismo que antes', () => {
    expect(inferNextDueMonth(loan(), [], TODAY)).toBe('2026-12');
    expect(inferNextDueMonth(loan({ dueDay: 20 }), [], TODAY)).toBe('2027-01');
  });

  it('con la cuota de este mes ya pagada, la próxima es la del mes que viene', () => {
    expect(inferNextDueMonth(loan(), [paid(5, '2026-12-23')], TODAY)).toBe('2027-01');
  });

  it('con el último pago el mes pasado, la próxima es la de este mes', () => {
    expect(inferNextDueMonth(loan(), [paid(4, '2026-11-27')], TODAY)).toBe('2026-12');
  });

  it('si el día ya pasó y este mes no se pagó, la cuota está atrasada (no salta al mes siguiente)', () => {
    expect(inferNextDueMonth(loan({ dueDay: 20 }), [paid(4, '2026-11-20')], TODAY)).toBe('2026-12');
  });

  it('un pago adelantado (el 30 por la cuota del 5) cuenta para el mes siguiente', () => {
    expect(inferNextDueMonth(loan({ dueDay: 5 }), [paid(4, '2026-11-30')], TODAY)).toBe('2027-01');
  });

  it('un pago atrasado (el 2 por la cuota del 28) cuenta para el mes anterior', () => {
    expect(inferNextDueMonth(loan(), [paid(4, '2026-12-02')], TODAY)).toBe('2026-12');
  });

  it('si el último pago es de hace meses no marca un atraso enorme: supone lo de antes', () => {
    expect(inferNextDueMonth(loan(), [paid(4, '2026-06-28')], TODAY)).toBe('2026-12');
  });

  it('dos cuotas pagadas el mismo día, una por adelantado: la próxima es la de dos meses después', () => {
    const payments = [
      paid(1, '2026-09-10'),
      paid(2, '2026-10-10'),
      paid(3, '2026-11-10'),
      paid(4, '2026-12-01'),
      paid(5, '2026-12-01'),
    ];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-02');
  });

  it('dos cuotas pagadas el mismo día para ponerse al día: la próxima es la del mes que viene', () => {
    const payments = [paid(1, '2026-09-10'), paid(2, '2026-10-10'), paid(3, '2026-12-09'), paid(4, '2026-12-09')];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-01');
  });

  it('si las opiniones empatan vale la del pago más reciente', () => {
    const payments = [
      paid(1, '2026-12-01', { createdAt: '2026-12-01T09:00:00-03:00' }),
      paid(2, '2026-12-01', { createdAt: '2026-12-01T09:00:05-03:00' }),
    ];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-01');
  });

  it('no depende del orden en que llegan los pagos, ni los cambia', () => {
    const payments = [paid(3, '2026-11-10'), paid(5, '2026-12-01'), paid(1, '2026-09-10'), paid(4, '2026-12-01'), paid(2, '2026-10-10')];
    const copy = payments.map((payment) => ({ ...payment }));

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-02');
    expect(payments).toEqual(copy);
  });

  it('un pago sin fecha no opina', () => {
    expect(inferNextDueMonth(loan(), [paid(5, '')], TODAY)).toBe('2026-12');
    expect(inferNextDueMonth(loan(), [paid(4, '2026-11-27'), paid(5, '')], TODAY)).toBe('2026-12');
  });

  it('no usa el número de la descripción: uno mal escrito o absurdo no corre el calendario', () => {
    const mistyped = [paid(1, '2026-10-10'), paid(2, '2026-11-10'), paid(30, '2026-12-10')];
    const absurd = [paid(1, '2026-11-28'), paid('99999999999999999999', '2026-12-23')];
    const renamed = [paid(4, '2026-11-27'), paid(5, '2026-12-23', { description: 'Auto diciembre' })];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), mistyped, TODAY)).toBe('2027-01');
    expect(inferNextDueMonth(loan(), absurd, TODAY)).toBe('2027-01');
    expect(inferNextDueMonth(loan(), renamed, TODAY)).toBe('2027-01');
  });

  it('una cuota borrada y vuelta a registrar con otro número no agrega un mes', () => {
    const payments = [paid(1, '2026-10-10'), paid(2, '2026-11-10'), paid(4, '2026-12-10')];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-01');
  });

  it('si falta el registro de un pago del medio, vale el último pago: no inventa un atraso', () => {
    const payments = [paid(1, '2026-09-10'), paid(2, '2026-10-10'), paid(4, '2026-12-10')];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-01');
  });

  it('tres cuotas pagadas el mismo día, dos por adelantado', () => {
    const payments = [paid(1, '2026-10-10'), paid(2, '2026-11-10'), paid(3, '2026-12-10'), paid(4, '2026-12-10'), paid(5, '2026-12-10')];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), payments, TODAY)).toBe('2027-03');
  });

  it('un pago con fecha futura cuenta como hecho hoy: un año mal escrito no corre el calendario', () => {
    const wrongYear = [paid(1, '2026-10-10'), paid(2, '2026-11-10'), paid(3, '2027-11-10')];
    const farFuture = [paid(1, '2026-10-10'), paid(2, '2026-11-10'), paid(3, '2062-11-10')];

    expect(inferNextDueMonth(loan({ dueDay: 10 }), wrongYear, TODAY)).toBe('2027-01');
    expect(inferNextDueMonth(loan({ dueDay: 10 }), farFuture, TODAY)).toBe('2027-01');
  });

  it('un pago cargado con la fecha del vencimiento, unos días adelante, sigue contando', () => {
    expect(inferNextDueMonth(loan(), [paid(4, '2026-11-27'), paid(5, '2026-12-28')], TODAY)).toBe('2027-01');
  });

  it('fechas con forma de fecha pero imposibles no rompen nada', () => {
    const payments = [paid(1, '2026-13-45'), paid(2, '0000-00-00'), paid(3, '9999-99-99')];

    expect(() => inferNextDueMonth(loan(), payments, TODAY)).not.toThrow();
    expect(inferNextDueMonth(loan(), payments, TODAY)).toMatch(/^\d{4}-\d{2}$/);
  });
});
