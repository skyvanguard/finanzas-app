// Textos de la lista de pagos del mes: la nota de cada fila, las preguntas
// antes de deshacer o quitar un pago y el resumen de lo que traería un respaldo
// de "Pagos Mensuales". Lógica pura.

import { formatListAmount, currencyUnit } from '../domain/money';
import { MARKED, PENDING, REGISTERED } from '../domain/monthlyPayments';
import { formatDayMonth, formatMonthLong } from './dateLabels';

const plural = (count, one, many) => (count === 1 ? one : many);

// "1.500.000 Gs" o "12,99 US$": en una frase el monto va siempre con su unidad.
const amountWithUnit = (amount, currency) => {
  const text = formatListAmount(amount, currency);
  const unit = currencyUnit(currency);
  return text.includes(unit) ? text : `${text} ${unit}`;
};

const loanNote = (row) => {
  if (row.status !== PENDING) return { text: `Pagada el ${formatDayMonth(row.transaction.date)}`, isAlert: false };
  const installment = `Cuota ${row.installment}/${row.loan.totalInstallments}`;
  if (!row.isForecast && row.daysLeft < 0) return { text: `${installment} · atrasada ${-row.daysLeft}d`, isAlert: true };
  return { text: `${installment} · vence el ${formatDayMonth(row.dueDate)}`, isAlert: false };
};

/**
 * Nota que acompaña al nombre en una fila de la lista.
 * @param {object} row fila de `monthRows`
 * @returns {{ text: string, isAlert: boolean } | null} null si no hay nada que decir
 */
export const rowNote = (row) => {
  if (row.kind === 'loan') return loanNote(row);
  if (row.status === MARKED) return { text: 'Solo marcado', isAlert: false };
  if (row.status !== REGISTERED) return null;
  const verb = row.transaction.type === 'transfer' ? 'Transferido' : 'Pagado';
  return { text: `${verb} el ${formatDayMonth(row.transaction.date)}`, isAlert: false };
};

/**
 * Pregunta antes de destildar un pago registrado con un movimiento: destildar
 * elimina ese movimiento y la plata vuelve a la cuenta.
 * @param {object} row fila registrada de `monthRows`
 * @returns {string}
 */
export const untickQuestion = (row) => {
  const amount = amountWithUnit(row.paidAmount, row.currency);
  const date = formatDayMonth(row.transaction.date);
  if (row.kind === 'loan') {
    return `¿Eliminar el pago de esta cuota de "${row.name}"?\n\nSe borra el gasto de ${amount} del ${date} y la cuota vuelve a quedar pendiente en el préstamo.`;
  }
  const movement = row.transaction.type === 'transfer' ? 'la transferencia' : 'el gasto';
  return `¿Destildar "${row.name}"?\n\nSe borra ${movement} de ${amount} del ${date} y la plata vuelve a la cuenta.`;
};

/**
 * Pregunta antes de quitar un pago de la lista.
 * @param {object} payment
 * @param {string|null} archivedFrom mes ('YYYY-MM') desde el que deja de aparecer
 *   un pago que ya se hizo alguna vez (`archiveMonth`); null si nunca se hizo y
 *   se borra del todo
 * @returns {string}
 */
export const removeQuestion = (payment, archivedFrom) =>
  archivedFrom === null
    ? `¿Quitar "${payment.name}" de la lista?`
    : `¿Quitar "${payment.name}" de la lista?\n\nDeja de aparecer desde ${formatMonthLong(archivedFrom)}. Los meses ya pagados y sus movimientos quedan como están.`;

/** Aviso al tildar la cuota de un préstamo mirando un mes que todavía no llegó. */
export const FUTURE_INSTALLMENT =
  'Esta cuota es de un mes que todavía no llegó.\n\nSi quieres pagarla por adelantado, regístrala desde la sección Préstamos.';

const namesList = (names) => names.join(', ');

/**
 * Resumen, para confirmar, de lo que traería un respaldo de "Pagos Mensuales".
 * @param {object} plan resultado de `planPagosImport`
 * @returns {{ canImport: boolean, message: string }} `canImport` es false si no hay nada nuevo
 */
export const pagosImportSummary = (plan) => {
  const added = plan.items.length;
  const marked = plan.items.filter((item) => item.marks.length > 0).length;
  const lines = [];
  if (plan.skippedAsLoans.length > 0) {
    const count = plan.skippedAsLoans.length;
    lines.push(
      `${plural(count, 'No se copia 1 porque es', `No se copian ${count} porque son`)} la cuota de un préstamo, que ya aparece sola: ${namesList(plan.skippedAsLoans)}. ${plural(count, 'Si es otra cosa, agrégalo', 'Si alguno es otra cosa, agrégalo')} después con "Agregar pago".`,
    );
  }
  if (plan.skippedAsExisting.length > 0) {
    const count = plan.skippedAsExisting.length;
    lines.push(`${plural(count, '1 ya está', `${count} ya están`)} en la lista y no se ${plural(count, 'repite', 'repiten')}.`);
  }
  if (plan.oddAmounts.length > 0) {
    lines.push(`Quedan con monto variable, porque no se entendió su monto: ${namesList(plan.oddAmounts)}.`);
  }
  if (marked > 0) {
    lines.push(
      `${plural(marked, '1 queda marcado', `${marked} quedan marcados`)} como ya ${plural(marked, 'pagado', 'pagados')} este mes, sin registrar ningún movimiento.`,
    );
  }
  const headline =
    added === 0
      ? 'El archivo no trae pagos nuevos para agregar.'
      : `Se ${plural(added, 'va a agregar 1 pago', `van a agregar ${added} pagos`)} a la lista.`;
  return { canImport: added > 0, message: [headline, ...lines].join('\n\n') };
};
