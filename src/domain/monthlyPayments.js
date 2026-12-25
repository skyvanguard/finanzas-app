// Pagos del mes: la lista de pagos que se repiten todos los meses y el estado
// de cada uno en un mes dado. Todo acá es puro; las escrituras viven en
// `src/db/database.js`.
//
// Un pago queda hecho en un mes de dos maneras:
//  - con el movimiento que lo registra (un gasto o una transferencia), que lleva
//    `monthlyPaymentId` y `paymentMonth`. Borrar ese movimiento lo deja pendiente;
//  - con una marca ("solo marcar"), guardada en el propio pago con su monto.
// `paymentMonth` es el mes de la lista al que pertenece el pago, que puede no
// ser el de la fecha del movimiento (el alquiler de diciembre pagado el 2 de enero).
//
// Las cuotas de los préstamos no se guardan como pagos: salen solas de los
// préstamos y de sus pagos, por la fecha en que se pagaron.

import {
  addMonths,
  daysUntilDue,
  dueDateIn,
  endMonthOf,
  isMonth,
  monthOf,
  nextDueDateOf,
  nextDueMonthOf,
} from './loanSchedule';
import { DEFAULT_CURRENCY, accountsInCurrency, currencyOf, sumByCurrency } from './money';
import { safeHexColor } from '../utils/safeColor';

/** Clave de ajustes: color de cada grupo, `{ [grupo]: '#rrggbb' }`. */
export const GROUP_COLORS_KEY = 'paymentGroupColors';
/** Clave de ajustes: "Disponible inicial" por mes, `[{ month, amount }]` en guaraníes. */
export const BUDGETS_KEY = 'paymentBudgets';
/** Grupo con el que se muestran las cuotas de los préstamos. */
export const LOANS_GROUP = 'Préstamos';

export const MAX_NAME_LENGTH = 60;
export const MAX_GROUP_LENGTH = 30;

export const PENDING = 'pending';
export const REGISTERED = 'registered';
export const MARKED = 'marked';

const EXPENSE = 'expense';
const TRANSFER = 'transfer';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const byMonth = (a, b) => a.month.localeCompare(b.month);
const byOrder = (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (a.id ?? 0) - (b.id ?? 0);

/** Texto para comparar nombres: sin tildes, en mayúsculas y con un solo espacio. */
export const normalizeName = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();

const MIN_WORD_LENGTH = 3;

/**
 * Palabras de un nombre, para compararlo con otro: sin tildes, en mayúsculas,
 * sin signos ni emojis, sin repetir y sin las de menos de 3 letras ("DE", "LA").
 * @returns {string[]}
 */
export const nameWords = (text) => [
  ...new Set(
    normalizeName(text)
      .split(/[^A-Z0-9]+/)
      .filter((word) => word.length >= MIN_WORD_LENGTH),
  ),
];

// --- Vínculo entre un movimiento y el pago que registra ---

/** @returns {boolean} true si el movimiento registra un pago del mes */
export const isMonthlyPaymentMovement = (transaction) =>
  Number.isInteger(transaction?.monthlyPaymentId) && isMonth(transaction?.paymentMonth);

/** Copia del movimiento sin el vínculo con un pago del mes: queda como un movimiento común. */
export const withoutPaymentLink = (transaction) => {
  const { monthlyPaymentId: _id, paymentMonth: _month, ...rest } = transaction;
  return rest;
};

/** Movimiento que registra ese pago en ese mes, o null. */
export const movementOf = (transactions, paymentId, month) =>
  transactions.find(
    (transaction) => transaction.monthlyPaymentId === paymentId && transaction.paymentMonth === month,
  ) ?? null;

// --- Marcas ("solo marcar") ---

const marksOf = (payment) => (Array.isArray(payment?.marks) ? payment.marks : []);

/** Marca del pago en ese mes, o null. */
export const markIn = (payment, month) => marksOf(payment).find((mark) => mark.month === month) ?? null;

/** Copia del pago marcado como hecho en ese mes, por ese monto. */
export const withMark = (payment, month, amount) => ({
  ...payment,
  marks: [...marksOf(payment).filter((mark) => mark.month !== month), { month, amount }].sort(byMonth),
});

/** Copia del pago sin la marca de ese mes. */
export const withoutMark = (payment, month) => ({
  ...payment,
  marks: marksOf(payment).filter((mark) => mark.month !== month),
});

// --- En qué meses aparece un pago ---

/** @returns {boolean} true si el pago aparece en la lista de ese mes */
export const isActiveIn = (payment, month) =>
  (!isMonth(payment.fromMonth) || payment.fromMonth <= month) &&
  (!isMonth(payment.archivedFrom) || month < payment.archivedFrom);

/** @returns {boolean} true si el pago ya se hizo algún mes (con movimiento o con marca) */
export const hasHistory = (payment, transactions) =>
  marksOf(payment).length > 0 || transactions.some((transaction) => transaction.monthlyPaymentId === payment.id);

/**
 * Mes desde el que deja de aparecer un pago que se quita de la lista mirando
 * `viewedMonth`: ese mes o, si el pago se hizo en él o en uno posterior, el
 * siguiente al último en que se hizo. Así ningún mes con el pago hecho cambia.
 * @returns {string} 'YYYY-MM'
 */
export const archiveMonth = (payment, transactions, viewedMonth) => {
  const doneMonths = [
    ...marksOf(payment).map((mark) => mark.month),
    ...transactions
      .filter((transaction) => transaction.monthlyPaymentId === payment.id)
      .map((transaction) => transaction.paymentMonth),
  ]
    .filter(isMonth)
    .sort();
  if (doneMonths.length === 0) return viewedMonth;
  const afterLastDone = addMonths(doneMonths.at(-1), 1);
  return afterLastDone > viewedMonth ? afterLastDone : viewedMonth;
};

/** Orden para un pago nuevo: después de todos los que hay. */
export const nextOrder = (payments) =>
  payments.reduce((highest, payment) => Math.max(highest, Number(payment.order) || 0), 0) + 1;

/** Grupos que usan los pagos, sin repetir y en orden alfabético. */
export const groupsOf = (payments) =>
  [...new Set(payments.map((payment) => payment.group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));

// --- Lo que se carga al crear o editar un pago ---

const cleanText = (text, maxLength) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength);

/**
 * Campos de un pago tal como se guardan: textos recortados y monto entero, o
 * null si es variable (vacío o cero).
 */
export const paymentFields = ({ name, group, amount }) => ({
  name: cleanText(name, MAX_NAME_LENGTH),
  group: cleanText(group, MAX_GROUP_LENGTH),
  amount: Number.isSafeInteger(amount) && amount > 0 ? amount : null,
});

/** Mensaje para el usuario si con esos campos no se puede guardar el pago; null si se puede. */
export const paymentProblem = (fields) => (paymentFields(fields).name === '' ? 'Escribe un nombre para el pago' : null);

// --- Lo que entra desde un backup ---

const idOrNull = (value) => (Number.isInteger(value) ? value : null);

const safeRemembered = (remembered) => {
  if (!isRecord(remembered)) return null;
  return {
    type: remembered.type === TRANSFER ? TRANSFER : EXPENSE,
    accountId: idOrNull(remembered.accountId),
    subaccountId: idOrNull(remembered.subaccountId),
    toAccountId: idOrNull(remembered.toAccountId),
    toSubaccountId: idOrNull(remembered.toSubaccountId),
    categoryId: idOrNull(remembered.categoryId),
  };
};

const safeMarks = (marks) =>
  (Array.isArray(marks) ? marks : [])
    .filter((mark) => isRecord(mark) && isMonth(mark.month))
    .map((mark) => ({ month: mark.month, amount: Number.isSafeInteger(mark.amount) && mark.amount >= 0 ? mark.amount : 0 }))
    .sort(byMonth);

/**
 * Pago leído de un backup, con cada campo en su forma: textos recortados, monto
 * entero o null, meses válidos, marcas y recuerdos bien formados. Lo demás que
 * traiga el registro (id, moneda, fecha de alta) se conserva.
 */
export const sanitizePayment = (record) => {
  const { fromMonth, archivedFrom, ...rest } = record;
  return {
    ...rest,
    ...paymentFields(record),
    name: paymentFields(record).name || 'Pago',
    order: Number.isFinite(record.order) ? record.order : 0,
    marks: safeMarks(record.marks),
    remembered: safeRemembered(record.remembered),
    ...(isMonth(fromMonth) ? { fromMonth } : {}),
    ...(isMonth(archivedFrom) ? { archivedFrom } : {}),
  };
};

/** Colores por grupo leídos de un backup: solo nombres de grupo con un color #rrggbb. */
export const sanitizeGroupColors = (colors) =>
  Object.fromEntries(
    Object.entries(isRecord(colors) ? colors : {})
      .map(([group, color]) => [cleanText(group, MAX_GROUP_LENGTH), safeHexColor(color, null)])
      .filter(([group, color]) => group !== '' && color !== null),
  );

/**
 * Color guardado de un grupo, o null. Solo cuentan las claves propias: un grupo
 * puede llamarse "constructor" o "valueOf", que todo objeto ya trae heredados.
 * @returns {string|null}
 */
export const groupColorOf = (groupColors, group) =>
  isRecord(groupColors) && Object.hasOwn(groupColors, group) ? groupColors[group] : null;

/** Presupuestos leídos de un backup: solo meses válidos con un monto, en orden. */
export const sanitizeBudgets = (budgets) =>
  [...validBudgets(budgets)].map(({ month, amount }) => ({ month, amount })).sort(byMonth);

// --- Lo recordado del último registro ---

const findSubaccount = (account, subaccountId) =>
  account?.subaccounts?.find((subaccount) => subaccount.id === subaccountId) ?? null;

const NOTHING_REMEMBERED = {
  type: EXPENSE,
  accountId: null,
  subaccountId: null,
  toAccountId: null,
  toSubaccountId: null,
  categoryId: null,
};

// Lo recordado, dejando en null lo que no está en esas cuentas ni en esas categorías.
const existingOf = (remembered, accounts, categories) => {
  const side = (accountId, subaccountId) => {
    const account = (accounts || []).find((candidate) => candidate.id === accountId) ?? null;
    return { accountId: account?.id ?? null, subaccountId: findSubaccount(account, subaccountId)?.id ?? null };
  };
  const from = side(remembered.accountId, remembered.subaccountId);
  const to = side(remembered.toAccountId, remembered.toSubaccountId);
  const category = (categories || []).find((candidate) => candidate.id === remembered.categoryId);
  return {
    type: remembered.type === TRANSFER ? TRANSFER : EXPENSE,
    accountId: from.accountId,
    subaccountId: from.subaccountId,
    toAccountId: to.accountId,
    toSubaccountId: to.subaccountId,
    categoryId: category?.id ?? null,
  };
};

/**
 * Con qué se abre el registro de un pago: lo recordado de la última vez, ya
 * revisado contra lo que existe hoy. Cuentas borradas o de otra moneda,
 * subdivisiones y categorías que ya no están quedan en null.
 * @returns {{ type: string, accountId: number|null, subaccountId: number|null, toAccountId: number|null, toSubaccountId: number|null, categoryId: number|null }}
 */
export const registerDefaults = (payment, accounts, categories) =>
  existingOf(
    isRecord(payment.remembered) ? payment.remembered : {},
    accountsInCurrency(accounts, currencyOf(payment)),
    (categories || []).filter((category) => category.type === EXPENSE),
  );

/**
 * Copia del pago que solo recuerda cuentas, subdivisiones y categorías de esas
 * listas. Se usa al importar: lo que el archivo no trae no puede quedar recordado.
 */
export const withExistingRemembered = (payment, accounts, categories) =>
  isRecord(payment.remembered)
    ? { ...payment, remembered: existingOf(payment.remembered, accounts, categories) }
    : payment;

const byId = (records) => new Map((records || []).map((record) => [record.id, record]));
const sameAsIn = (before) => (record) =>
  before.has(record.id) && normalizeName(before.get(record.id).name) === normalizeName(record.name);

/**
 * De las cuentas (con sus subdivisiones) y categorías de `after`, las que ya
 * estaban en `before` con el mismo id y el mismo nombre. Cuando una importación
 * reemplaza las cuentas pero conserva la lista de pagos, un id puede pasar a ser
 * otra cuenta: lo recordado solo vale si sigue siendo lo mismo.
 * @param {{ accounts: object[], categories: object[] }} before
 * @param {{ accounts: object[], categories: object[] }} after
 * @returns {{ accounts: object[], categories: object[] }}
 */
export const unchangedBetween = (before, after) => {
  const accountsBefore = byId(before.accounts);
  return {
    accounts: (after.accounts || []).filter(sameAsIn(accountsBefore)).map((account) => ({
      ...account,
      subaccounts: (account.subaccounts || []).filter(sameAsIn(byId(accountsBefore.get(account.id).subaccounts))),
    })),
    categories: (after.categories || []).filter(sameAsIn(byId(before.categories))),
  };
};

/**
 * Lo que el pago recuerda después de registrarlo con ese movimiento. Lo que
 * ese tipo de movimiento no usa (la categoría en una transferencia, el destino
 * en un gasto) se conserva de la vez anterior.
 */
export const rememberedAfter = (payment, movement) => {
  const previous = { ...NOTHING_REMEMBERED, ...(isRecord(payment.remembered) ? payment.remembered : {}) };
  if (movement.type === TRANSFER) {
    return {
      ...previous,
      type: TRANSFER,
      accountId: movement.fromAccountId ?? null,
      subaccountId: movement.fromSubaccountId ?? null,
      toAccountId: movement.toAccountId ?? null,
      toSubaccountId: movement.toSubaccountId ?? null,
    };
  }
  return {
    ...previous,
    type: EXPENSE,
    accountId: movement.accountId ?? null,
    subaccountId: movement.subaccountId ?? null,
    categoryId: movement.categoryId ?? null,
  };
};

const forgetSide = (remembered, accountKey, subaccountKey, accountId, subaccountId) => {
  if (remembered[accountKey] !== accountId) return remembered;
  if (subaccountId === undefined) return { ...remembered, [accountKey]: null, [subaccountKey]: null };
  return remembered[subaccountKey] === subaccountId ? { ...remembered, [subaccountKey]: null } : remembered;
};

/**
 * Copia del pago que ya no recuerda la cuenta borrada (o, si se indica, solo esa
 * subdivisión). Devuelve el mismo objeto si no la recordaba. Hace falta porque
 * una cuenta o subdivisión nueva puede recibir más adelante ese mismo id.
 */
export const withoutRememberedAccount = (payment, accountId, subaccountId = undefined) => {
  if (!isRecord(payment.remembered)) return payment;
  const withoutFrom = forgetSide(payment.remembered, 'accountId', 'subaccountId', accountId, subaccountId);
  const remembered = forgetSide(withoutFrom, 'toAccountId', 'toSubaccountId', accountId, subaccountId);
  return remembered === payment.remembered ? payment : { ...payment, remembered };
};

/** Copia del pago que ya no recuerda la categoría borrada; el mismo objeto si no la recordaba. */
export const withoutRememberedCategory = (payment, categoryId) =>
  isRecord(payment.remembered) && payment.remembered.categoryId === categoryId
    ? { ...payment, remembered: { ...payment.remembered, categoryId: null } }
    : payment;

// --- Estado de un mes ---

const amountOf = (record) => Number(record?.amount) || 0;

const statusOf = (movement, mark) => {
  if (movement) return REGISTERED;
  return mark ? MARKED : PENDING;
};

const paymentRow = (payment, transactions, month) => {
  const movement = movementOf(transactions, payment.id, month);
  const mark = movement ? null : markIn(payment, month);
  return {
    key: `payment-${payment.id}`,
    kind: 'payment',
    payment,
    name: payment.name,
    group: payment.group || '',
    currency: currencyOf(payment),
    amount: Number.isInteger(payment.amount) && payment.amount > 0 ? payment.amount : null,
    status: statusOf(movement, mark),
    paidAmount: amountOf(movement ?? mark),
    transaction: movement,
  };
};

const isActiveLoan = (loan) => (Number(loan.paidInstallments) || 0) < (Number(loan.totalInstallments) || 0);

const monthNumber = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

// Cuota pendiente de un préstamo en la lista de un mes, o null si no hay.
// - Mes actual: la próxima cuota, si ya venció o vence en el mes.
// - Mes futuro: la que tocará ese mes pagando al día (`isForecast`). Todavía no
//   se registra desde ahí: las cuotas se pagan de a una y cuentan en el mes de
//   la fecha del pago.
// - Mes pasado: ninguna. Ahí queda solo lo que se pagó; una cuota atrasada se
//   paga hoy y figura en el mes actual.
const dueInstallment = (loan, month, today) => {
  const currentMonth = monthOf(today);
  const nextDueMonth = nextDueMonthOf(loan, today);
  if (!isActiveLoan(loan) || month < currentMonth || nextDueMonth > month) return null;
  const nextInstallment = (Number(loan.paidInstallments) || 0) + 1;
  if (month === currentMonth) {
    return {
      installment: nextInstallment,
      dueDate: nextDueDateOf(loan, today),
      daysLeft: daysUntilDue(loan, today),
      isForecast: false,
    };
  }
  if (month > endMonthOf(loan, today)) return null;
  return {
    installment: nextInstallment + monthNumber(month) - monthNumber(nextDueMonth),
    dueDate: dueDateIn(month, loan.dueDay),
    daysLeft: null,
    isForecast: true,
  };
};

const oldestFirst = (a, b) => String(a.date).localeCompare(String(b.date)) || (a.id ?? 0) - (b.id ?? 0);

const loanRows = (loan, transactions, month, today) => {
  const base = { kind: 'loan', loan, name: loan.name, group: LOANS_GROUP, currency: currencyOf(loan) };
  const paid = transactions
    .filter((transaction) => transaction.loanId === loan.id && monthOf(transaction.date) === month)
    .sort(oldestFirst)
    .map((transaction) => ({
      ...base,
      key: `loan-${loan.id}-paid-${transaction.id}`,
      amount: amountOf(transaction),
      status: REGISTERED,
      paidAmount: amountOf(transaction),
      transaction,
    }));
  const due = dueInstallment(loan, month, today);
  if (due === null) return paid;
  return [
    ...paid,
    {
      ...base,
      key: `loan-${loan.id}-due`,
      amount: amountOf({ amount: loan.monthlyPayment }) || null,
      status: PENDING,
      paidAmount: 0,
      transaction: null,
      ...due,
    },
  ];
};

/**
 * Filas de la lista de un mes: primero los pagos, en su orden, y después las
 * cuotas de los préstamos (las pagadas ese mes y la pendiente, si hay).
 * Cada fila: `{ key, kind: 'payment'|'loan', name, group, currency, amount (lo
 * previsto; null si es variable), status, paidAmount, transaction }`. La cuota
 * pendiente de un préstamo lleva además `{ installment, dueDate, daysLeft, isForecast }`.
 * @param {{ payments: object[], loans: object[], transactions: object[], month: string, today: string }} data
 * @returns {object[]}
 */
export const monthRows = ({ payments, loans, transactions, month, today }) => [
  ...payments
    .filter((payment) => isActiveIn(payment, month))
    .sort(byOrder)
    .map((payment) => paymentRow(payment, transactions, month)),
  ...loans.flatMap((loan) => loanRows(loan, transactions, month, today)),
];

/**
 * Resumen de las filas de un mes. Los montos van separados por moneda; lo
 * pendiente suma solo los pagos con monto fijo.
 * @returns {{ totalCount: number, paidCount: number, paidByCurrency: Record<string, number>, pendingByCurrency: Record<string, number>, hasVariablePending: boolean }}
 */
export const monthTotals = (rows) => {
  const done = rows.filter((row) => row.status !== PENDING);
  const pending = rows.filter((row) => row.status === PENDING);
  return {
    totalCount: rows.length,
    paidCount: done.length,
    paidByCurrency: sumByCurrency(done, (row) => row.paidAmount),
    pendingByCurrency: sumByCurrency(pending, (row) => row.amount ?? 0),
    hasVariablePending: pending.some((row) => row.amount === null),
  };
};

// --- "Disponible inicial" (presupuesto, en guaraníes) ---

// Un monto, o null: "sin disponible inicial desde ese mes".
const isBudgetAmount = (amount) => amount === null || (Number.isSafeInteger(amount) && amount >= 0);

const validBudgets = (budgets) =>
  (Array.isArray(budgets) ? budgets : []).filter((budget) => isMonth(budget?.month) && isBudgetAmount(budget.amount));

/**
 * "Disponible inicial" que vale para un mes: el último definido hasta ese mes.
 * Null si para ese mes todavía no había ninguno (definirlo en un mes no cambia
 * los anteriores) o si el último se dejó sin definir.
 * @returns {number|null}
 */
export const budgetFor = (budgets, month) =>
  [...validBudgets(budgets)]
    .sort(byMonth)
    .filter((budget) => budget.month <= month)
    .at(-1)?.amount ?? null;

/**
 * Lista de presupuestos con el de ese mes definido (vale también para los meses
 * siguientes). Con `amount` null, desde ese mes no hay disponible inicial.
 */
export const withBudget = (budgets, month, amount) =>
  [...validBudgets(budgets).filter((budget) => budget.month !== month), { month, amount }].sort(byMonth);

/**
 * Lo que queda del "Disponible inicial" después de lo ya pagado en guaraníes.
 * @returns {number|null} null si no hay presupuesto definido
 */
export const remainingBudget = (budget, totals) =>
  budget === null ? null : budget - (totals.paidByCurrency[DEFAULT_CURRENCY] || 0);
