import { describe, it, expect } from 'vitest';
import { MARKED, PENDING, REGISTERED } from '../domain/monthlyPayments';
import { pagosImportSummary, removeQuestion, rowNote, untickQuestion } from './paymentTexts';

const paymentRow = (fields = {}) => ({
  kind: 'payment',
  name: 'ALQUILER',
  currency: 'PYG',
  status: PENDING,
  paidAmount: 0,
  transaction: null,
  ...fields,
});

const loanRow = (fields = {}) => ({
  kind: 'loan',
  name: 'Auto',
  currency: 'PYG',
  loan: { paidInstallments: 4, totalInstallments: 12 },
  status: PENDING,
  paidAmount: 0,
  transaction: null,
  installment: 5,
  dueDate: '2026-12-28',
  daysLeft: 4,
  isForecast: false,
  ...fields,
});

const expense = { type: 'expense', date: '2026-12-05' };

describe('nota de cada fila', () => {
  it('un pago pendiente no lleva nota', () => {
    expect(rowNote(paymentRow())).toBeNull();
  });

  it('un pago registrado dice cuándo, y si fue una transferencia', () => {
    expect(rowNote(paymentRow({ status: REGISTERED, transaction: expense }))).toEqual({ text: 'Pagado el 5 dic', isAlert: false });
    const transfer = { type: 'transfer', date: '2026-12-01' };
    expect(rowNote(paymentRow({ status: REGISTERED, transaction: transfer })).text).toBe('Transferido el 1 dic');
  });

  it('un pago solo marcado lo dice', () => {
    expect(rowNote(paymentRow({ status: MARKED }))).toEqual({ text: 'Solo marcado', isAlert: false });
  });

  it('una cuota pendiente dice cuál es y cuándo vence', () => {
    expect(rowNote(loanRow())).toEqual({ text: 'Cuota 5/12 · vence el 28 dic', isAlert: false });
  });

  it('una cuota atrasada avisa', () => {
    expect(rowNote(loanRow({ daysLeft: -3 }))).toEqual({ text: 'Cuota 5/12 · atrasada 3d', isAlert: true });
  });

  it('la cuota prevista de un mes futuro dice cuál será y cuándo vence, sin atraso', () => {
    const forecast = loanRow({ installment: 7, dueDate: '2027-02-28', daysLeft: null, isForecast: true });
    expect(rowNote(forecast)).toEqual({ text: 'Cuota 7/12 · vence el 28 feb', isAlert: false });
  });

  it('una cuota pagada dice cuándo', () => {
    expect(rowNote(loanRow({ status: REGISTERED, transaction: expense })).text).toBe('Pagada el 5 dic');
  });
});

describe('preguntas antes de deshacer', () => {
  it('destildar un gasto avisa que se borra y que la plata vuelve', () => {
    const row = paymentRow({ status: REGISTERED, paidAmount: 1500000, transaction: expense });
    expect(untickQuestion(row)).toBe(
      '¿Destildar "ALQUILER"?\n\nSe borra el gasto de 1.500.000 Gs del 5 dic y la plata vuelve a la cuenta.',
    );
  });

  it('destildar una transferencia en dólares lo dice con su unidad', () => {
    const row = paymentRow({ status: REGISTERED, currency: 'USD', paidAmount: 1299, transaction: { type: 'transfer', date: '2026-12-05' } });
    expect(untickQuestion(row)).toContain('Se borra la transferencia de 12,99 US$ del 5 dic');
  });

  it('eliminar el pago de una cuota avisa que vuelve a quedar pendiente', () => {
    const row = loanRow({ status: REGISTERED, paidAmount: 500000, transaction: expense });
    expect(untickQuestion(row)).toBe(
      '¿Eliminar el pago de esta cuota de "Auto"?\n\nSe borra el gasto de 500.000 Gs del 5 dic y la cuota vuelve a quedar pendiente en el préstamo.',
    );
  });

  it('quitar un pago sin historial solo pregunta', () => {
    expect(removeQuestion({ name: 'AGUA' }, null)).toBe('¿Quitar "AGUA" de la lista?');
  });

  it('quitar un pago con historial aclara que los meses pagados no cambian', () => {
    expect(removeQuestion({ name: 'AGUA' }, '2027-01')).toBe(
      '¿Quitar "AGUA" de la lista?\n\nDeja de aparecer desde Enero 2027. Los meses ya pagados y sus movimientos quedan como están.',
    );
  });
});

describe('resumen de lo que trae Pagos Mensuales', () => {
  const item = (name, marks = []) => ({ name, marks });
  const plan = (fields = {}) => ({ items: [], skippedAsLoans: [], skippedAsExisting: [], oddAmounts: [], ...fields });

  it('cuenta los pagos que se agregan', () => {
    expect(pagosImportSummary(plan({ items: [item('A'), item('B')] }))).toEqual({
      canImport: true,
      message: 'Se van a agregar 2 pagos a la lista.',
    });
    expect(pagosImportSummary(plan({ items: [item('A')] })).message).toBe('Se va a agregar 1 pago a la lista.');
  });

  it('explica lo que no se copia, lo que queda variable y lo que queda marcado', () => {
    const summary = pagosImportSummary(
      plan({
        items: [item('A', [{ month: '2026-12', amount: 1 }]), item('B', [{ month: '2026-12', amount: 1 }]), item('C')],
        skippedAsLoans: ['AUTO'],
        skippedAsExisting: ['X', 'Y'],
        oddAmounts: ['SEGURO'],
      }),
    );
    expect(summary.message).toBe(
      [
        'Se van a agregar 3 pagos a la lista.',
        'No se copia 1 porque es la cuota de un préstamo, que ya aparece sola: AUTO. Si es otra cosa, agrégalo después con "Agregar pago".',
        '2 ya están en la lista y no se repiten.',
        'Quedan con monto variable, porque no se entendió su monto: SEGURO.',
        '2 quedan marcados como ya pagados este mes, sin registrar ningún movimiento.',
      ].join('\n\n'),
    );
  });

  it('usa el singular donde corresponde', () => {
    const summary = pagosImportSummary(
      plan({ items: [item('A', [{ month: '2026-12', amount: 1 }])], skippedAsLoans: ['AUTO', 'MOTO'], skippedAsExisting: ['X'] }),
    );
    expect(summary.message).toContain(
      'No se copian 2 porque son la cuota de un préstamo, que ya aparece sola: AUTO, MOTO. Si alguno es otra cosa, agrégalo después con "Agregar pago".',
    );
    expect(summary.message).toContain('1 ya está en la lista y no se repite.');
    expect(summary.message).toContain('1 queda marcado como ya pagado este mes');
  });

  it('sin nada nuevo no hay nada que traer, y dice por qué', () => {
    expect(pagosImportSummary(plan({ skippedAsExisting: ['X', 'Y'] }))).toEqual({
      canImport: false,
      message: 'El archivo no trae pagos nuevos para agregar.\n\n2 ya están en la lista y no se repiten.',
    });
  });
});
