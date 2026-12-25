// Calendario de cuotas de un préstamo y vínculo entre cada pago y su préstamo.
// Funciones puras. Las fechas son textos locales: un día es 'YYYY-MM-DD' y un
// mes es 'YYYY-MM'.
//
// Glosario:
// - `nextDueMonth`: mes en que vence la próxima cuota sin pagar. Se guarda en el
//   préstamo; pagar una cuota lo adelanta un mes y borrar ese pago lo atrasa.
// - `loanId`: lo lleva el gasto que paga una cuota, para saber a qué préstamo
//   devolverla si el gasto se borra.

import { currencyOf } from './money';

/** Ajuste que marca que ya corrió la carga única de vínculos y vencimientos. */
export const LOAN_SCHEDULE_KEY = 'loanScheduleBackfilled';

const MONTHS_PER_YEAR = 12;
const MS_PER_DAY = 86_400_000;
const MONTH_PATTERN = /^(19|2\d)\d{2}-(0[1-9]|1[0-2])$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** @returns {boolean} true si es un mes 'YYYY-MM' entre 1900 y 2999 */
export const isMonth = (value) => typeof value === 'string' && MONTH_PATTERN.test(value);

const isDate = (value) => typeof value === 'string' && DATE_PATTERN.test(value);

/** Mes de un día: '2026-12-24' -> '2026-12'. */
export const monthOf = (date) => String(date).slice(0, 7);

const partsOf = (text) => text.split('-').map(Number);
const pad = (number, length = 2) => String(number).padStart(length, '0');

/**
 * Suma (o resta) meses a un mes.
 * @param {string} month 'YYYY-MM'
 * @param {number} count meses a sumar; negativo resta
 * @returns {string} 'YYYY-MM'
 */
export const addMonths = (month, count) => {
  const [year, monthNumber] = partsOf(month);
  const index = year * MONTHS_PER_YEAR + (monthNumber - 1) + count;
  return `${pad(Math.floor(index / MONTHS_PER_YEAR), 4)}-${pad((index % MONTHS_PER_YEAR) + 1)}`;
};

const daysInMonth = (month) => {
  const [year, monthNumber] = partsOf(month);
  return new Date(year, monthNumber, 0).getDate();
};

/**
 * Día en que vence la cuota de un mes. Un vencimiento el 29, 30 o 31 cae el
 * último día en los meses más cortos.
 * @param {string} month 'YYYY-MM'
 * @param {number|string} dueDay día de vencimiento del préstamo (1 a 31)
 * @returns {string} 'YYYY-MM-DD'
 */
export const dueDateIn = (month, dueDay) => {
  const day = Math.min(Math.max(1, Math.trunc(Number(dueDay)) || 1), daysInMonth(month));
  return `${month}-${pad(day)}`;
};

// Días de `from` a `to` (positivo si `to` es posterior). En UTC, para que un
// cambio de hora no sume ni quite un día.
const daysBetween = (from, to) => {
  const [fromYear, fromMonth, fromDay] = partsOf(from);
  const [toYear, toMonth, toDay] = partsOf(to);
  return Math.round((Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) / MS_PER_DAY);
};

/**
 * Mes que se supone cuando no hay nada guardado: este mes si el día de
 * vencimiento todavía no pasó, y si ya pasó, el siguiente.
 * @param {number|string} dueDay
 * @param {string} today 'YYYY-MM-DD'
 * @returns {string} 'YYYY-MM'
 */
export const assumedNextDueMonth = (dueDay, today) => {
  const month = monthOf(today);
  return dueDateIn(month, dueDay) >= today ? month : addMonths(month, 1);
};

/** Mes en que vence la próxima cuota sin pagar del préstamo. */
export const nextDueMonthOf = (loan, today) =>
  isMonth(loan?.nextDueMonth) ? loan.nextDueMonth : assumedNextDueMonth(loan?.dueDay, today);

/** Día en que vence la próxima cuota sin pagar, 'YYYY-MM-DD'. */
export const nextDueDateOf = (loan, today) => dueDateIn(nextDueMonthOf(loan, today), loan?.dueDay);

/**
 * Días que faltan para el vencimiento de la próxima cuota.
 * @returns {number} 0 si vence hoy; negativo si está atrasada
 */
export const daysUntilDue = (loan, today) => daysBetween(today, nextDueDateOf(loan, today));

const remainingInstallments = (loan) =>
  Math.max(0, (Number(loan.totalInstallments) || 0) - (Number(loan.paidInstallments) || 0));

/** Mes en que vence la última cuota: la próxima más las que quedan después. */
export const endMonthOf = (loan, today) =>
  addMonths(nextDueMonthOf(loan, today), Math.max(0, remainingInstallments(loan) - 1));

// --- Pagos de cuotas ---

/** Descripción del gasto que paga la próxima cuota: "Cuota 3/12 - Nombre". */
export const paymentDescription = (loan) =>
  `Cuota ${loan.paidInstallments + 1}/${loan.totalInstallments} - ${loan.name}`;

const PAYMENT_DESCRIPTION = /^Cuota \d+\/(\d+) - ([\s\S]*)$/;

// Lo que dice la descripción de un pago: "Cuota 3/12 - Auto" es una cuota de las
// 12 del préstamo "Auto". Null si la descripción no es la de una cuota.
const installmentOf = (transaction) => {
  const match = PAYMENT_DESCRIPTION.exec(transaction?.description || '');
  return match ? { total: Number(match[1]), name: match[2] } : null;
};

/** @returns {boolean} true si el movimiento es el pago de una cuota vinculado a un préstamo */
export const isLoanPayment = (transaction) => Number.isInteger(transaction?.loanId);

/** Copia del movimiento sin el vínculo con un préstamo: queda como un gasto común. */
export const withoutLoanLink = (transaction) => {
  const { loanId: _removed, ...rest } = transaction;
  return rest;
};

/** Copia del préstamo sin el mes de su próxima cuota. */
export const withoutNextDueMonth = (loan) => {
  const { nextDueMonth: _removed, ...rest } = loan;
  return rest;
};

// Un pago cargado antes de que existiera el préstamo no puede ser suyo: es de
// otro préstamo con el mismo nombre, ya borrado. Sin las dos fechas no se sabe.
const isFromBeforeLoan = (transaction, loan) => {
  const paidAt = Date.parse(transaction.createdAt);
  const loanCreatedAt = Date.parse(loan.createdAt);
  return Number.isFinite(paidAt) && Number.isFinite(loanCreatedAt) && paidAt < loanCreatedAt;
};

// Préstamo de un gasto con descripción de cuota y todavía sin vínculo: el único
// con ese nombre, ese total de cuotas y esa moneda que ya existía cuando se
// cargó el pago. Si hay dos iguales no se adivina.
const loanOfUnlinkedPayment = (transaction, loans) => {
  if (transaction.type !== 'expense' || isLoanPayment(transaction)) return null;
  // Un gasto que registra un pago del mes ya dice de qué es.
  if (Number.isInteger(transaction.monthlyPaymentId)) return null;
  const installment = installmentOf(transaction);
  if (!installment) return null;
  const candidates = loans.filter(
    (loan) =>
      loan.name === installment.name &&
      Number(loan.totalInstallments) === installment.total &&
      currencyOf(loan) === currencyOf(transaction) &&
      !isFromBeforeLoan(transaction, loan),
  );
  return candidates.length === 1 ? candidates[0] : null;
};

const newestFirst = (a, b) => {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
};

/**
 * Pagos de cuotas de antes de que la app guardara `loanId`: los reconoce por la
 * descripción ("Cuota 3/12 - Nombre") y devuelve las copias ya vinculadas.
 * Nunca vincula más pagos que cuotas pagadas tiene el préstamo (se queda con los
 * más recientes), ni pagos cargados antes de que el préstamo existiera: serían
 * de otro préstamo borrado con el mismo nombre.
 * @param {object[]} transactions
 * @param {object[]} loans
 * @returns {object[]} solo los movimientos que cambian
 */
export const linkLoanPayments = (transactions, loans) =>
  loans.flatMap((loan) =>
    transactions
      .filter((transaction) => loanOfUnlinkedPayment(transaction, loans) === loan)
      .sort(newestFirst)
      .slice(0, Math.max(0, Number(loan.paidInstallments) || 0))
      .map((transaction) => ({ ...transaction, loanId: loan.id })),
  );

// Mes de la cuota que cubre un pago hecho en `date`: el del vencimiento más
// cercano. Así un pago adelantado (el 30 por la cuota del 5) y uno atrasado
// (el 2 por la cuota del 28) cuentan para el mes que corresponde.
const coveredMonth = (date, dueDay) => {
  const month = monthOf(date);
  const distance = (candidate) => Math.abs(daysBetween(date, dueDateIn(candidate, dueDay)));
  return [addMonths(month, -1), month, addMonths(month, 1)].reduce((best, candidate) =>
    distance(candidate) < distance(best) ? candidate : best,
  );
};

// El valor más repetido de la lista; si empatan, el que aparece primero.
const mostRepeated = (values) => {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return values.reduce((best, value) => (counts.get(value) > counts.get(best) ? value : best));
};

// Mes de la cuota que sigue a la última pagada, según los meses que cubrió cada
// pago (del más reciente al más antiguo).
//
// Lo normal es el mes siguiente al que cubrió el último pago. No alcanza cuando
// se pagaron dos cuotas el mismo día: si una fue por adelantado, la próxima es un
// mes más tarde. Para distinguirlo de una cuota atrasada que se puso al día,
// opinan todos los pagos: como hay una cuota por mes, el pago que está `n`
// lugares antes del final dice que la próxima es `n` meses después del mes que
// cubrió. Vale la opinión más repetida (si empatan, la del pago más reciente),
// siempre que no quede antes de lo normal ni más adelante de lo que explican los
// pagos que cubren el último mes; si no, vale lo normal.
const monthAfterPayments = (coveredMonths) => {
  const afterLastPayment = addMonths(coveredMonths[0], 1);
  const paymentsForLastMonth = coveredMonths.filter((month) => month === coveredMonths[0]).length;
  const latestBelievable = addMonths(afterLastPayment, paymentsForLastMonth - 1);
  const voted = mostRepeated(coveredMonths.map((month, index) => addMonths(month, index + 1)));
  return voted >= afterLastPayment && voted <= latestBelievable ? voted : afterLastPayment;
};

// Un pago no pudo hacerse después de hoy. Una fecha futura es un error al
// escribirla (el año, casi siempre) y, tomada tal cual, correría el calendario
// hasta años adelante; se cuenta como un pago hecho hoy.
const notAfter = (date, today) => (date > today ? today : date);

/**
 * Mes de la próxima cuota para un préstamo que todavía no lo tiene guardado,
 * deducido de las fechas de sus pagos (ver `monthAfterPayments`). No usa el
 * número de cuota de la descripción, que se puede editar.
 *
 * Sin pagos con fecha, o si el resultado es un vencimiento de hace más de un mes
 * (lo más probable es que falten pagos por registrar), devuelve el que supone
 * `assumedNextDueMonth`.
 * @param {object} loan
 * @param {object[]} payments movimientos vinculados a ese préstamo
 * @param {string} today 'YYYY-MM-DD'
 * @returns {string} 'YYYY-MM'
 */
export const inferNextDueMonth = (loan, payments, today) => {
  const assumed = assumedNextDueMonth(loan.dueDay, today);
  const newestDates = payments
    .map((payment) => payment.date)
    .filter(isDate)
    .map((date) => notAfter(date, today))
    .sort()
    .reverse();
  if (newestDates.length === 0) return assumed;
  const inferred = monthAfterPayments(newestDates.map((date) => coveredMonth(date, loan.dueDay)));
  const oldestBelievable = addMonths(monthOf(today), -1);
  return !isMonth(inferred) || inferred < oldestBelievable ? assumed : inferred;
};
