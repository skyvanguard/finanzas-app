// Pagos del mes en IndexedDB: la lista (`monthlyPayments`), sus ajustes (colores
// de grupo y "Disponible inicial") y las escrituras que dejan un pago hecho.
//
// Un pago queda hecho con el movimiento que lo registra o con una marca; cuál
// de las dos cosas hay en cada mes lo decide `src/domain/monthlyPayments.js`.
// Registrar un pago guarda el movimiento, mueve los saldos y actualiza el pago
// en una sola transacción.

import { currencyOrDefault, getDB, insertTransaction, insertTransfer, runInTransaction } from './database';
import { PAYMENTS_STORE, SETTINGS_STORE } from '../domain/backup';
import { BusinessRuleError } from '../domain/errors';
import { isMonth, monthOf } from '../domain/loanSchedule';
import { currencyOf } from '../domain/money';
import {
  BUDGETS_KEY,
  GROUP_COLORS_KEY,
  archiveMonth,
  hasHistory,
  isActiveIn,
  movementOf,
  nextOrder,
  paymentFields,
  paymentProblem,
  rememberedAfter,
  sanitizeBudgets,
  sanitizeGroupColors,
  withBudget,
  withMark,
  withoutMark,
} from '../domain/monthlyPayments';
import { planPagosImport } from '../domain/pagosImport';
import { getLocalDate, getLocalDateTime } from '../utils/dateHelpers';
import { safeHexColor } from '../utils/safeColor';

const PAYMENT_ONLY = [PAYMENTS_STORE];
const PAYMENT_AND_SETTINGS = [PAYMENTS_STORE, SETTINGS_STORE];
const PAYMENT_HISTORY_STORES = [PAYMENTS_STORE, 'transactions'];
const REGISTER_STORES = [PAYMENTS_STORE, 'transactions', 'accounts'];
const SETTINGS_ONLY = [SETTINGS_STORE];
const IMPORT_STORES = [PAYMENTS_STORE, 'loans', 'accounts', 'categories', SETTINGS_STORE];

const PAYMENT_NOT_FOUND = 'Pago no encontrado';
const INVALID_MONTH = 'El mes no es válido';
const ALREADY_REGISTERED = 'Ese pago ya está registrado en ese mes';
const MISSING_AMOUNT = 'Escribe el monto del pago';
const DIFFERENT_CURRENCY = 'La cuenta debe ser de la misma moneda que el pago';
const MOVEMENT_TYPES = ['expense', 'transfer'];

export const DELETED = 'deleted';
export const ARCHIVED = 'archived';
export const MOVE_UP = -1;
export const MOVE_DOWN = 1;

const requireMonth = (month) => {
  if (!isMonth(month)) throw new BusinessRuleError(INVALID_MONTH);
};

const requirePayment = async (tx, id) => {
  const payment = await tx.objectStore(PAYMENTS_STORE).get(id);
  if (!payment) throw new BusinessRuleError(PAYMENT_NOT_FOUND);
  return payment;
};

const readSetting = async (tx, key) => (await tx.objectStore(SETTINGS_STORE).get(key))?.value;

// Guarda el color de un grupo de pagos. Un grupo vacío o un color que no es
// #rrggbb se ignoran.
const putGroupColor = async (tx, group, color) => {
  const safeColor = safeHexColor(color, null);
  if (group === '' || safeColor === null) return;
  const colors = sanitizeGroupColors(await readSetting(tx, GROUP_COLORS_KEY));
  await tx.objectStore(SETTINGS_STORE).put({ key: GROUP_COLORS_KEY, value: { ...colors, [group]: safeColor } });
};

// ---------------------------------------------------------------------------
// La lista
// ---------------------------------------------------------------------------

export const getMonthlyPayments = async () => {
  const db = await getDB();
  return db.getAll(PAYMENTS_STORE);
};

/**
 * Agrega un pago a la lista, al final. Aparece desde `month` (el mes que se
 * está mirando); la moneda se elige acá (PYG si no se indica) y no cambia después.
 * Con `groupColor`, el grupo del pago queda con ese color en la misma escritura.
 * @param {{ name: string, group?: string, amount: number|null, currency?: string }} fields
 * @param {string} month 'YYYY-MM'
 * @param {{ groupColor?: string|null }} [options]
 * @returns {Promise<number>} id del pago
 */
export const addMonthlyPayment = (fields, month, { groupColor = null } = {}) => {
  const problem = paymentProblem(fields);
  if (problem) throw new BusinessRuleError(problem);
  requireMonth(month);
  const currency = currencyOrDefault(fields.currency);
  return runInTransaction(PAYMENT_AND_SETTINGS, async (tx) => {
    const store = tx.objectStore(PAYMENTS_STORE);
    const payment = paymentFields(fields);
    const id = await store.add({
      ...payment,
      currency,
      order: nextOrder(await store.getAll()),
      fromMonth: month,
      marks: [],
      remembered: null,
      createdAt: getLocalDateTime(),
    });
    await putGroupColor(tx, payment.group, groupColor);
    return id;
  });
};

/**
 * Cambia el nombre, el grupo y el monto previsto de un pago. Los meses ya
 * hechos no cambian: cada uno guarda lo que se pagó.
 * Con `groupColor`, el grupo del pago queda con ese color en la misma escritura.
 * @param {number} id
 * @param {{ name: string, group?: string, amount: number|null }} fields
 * @param {{ groupColor?: string|null }} [options]
 * @returns {Promise<object>} el pago guardado
 */
export const updateMonthlyPayment = (id, fields, { groupColor = null } = {}) => {
  const problem = paymentProblem(fields);
  if (problem) throw new BusinessRuleError(problem);
  return runInTransaction(PAYMENT_AND_SETTINGS, async (tx) => {
    const updated = { ...(await requirePayment(tx, id)), ...paymentFields(fields) };
    await tx.objectStore(PAYMENTS_STORE).put(updated);
    await putGroupColor(tx, updated.group, groupColor);
    return updated;
  });
};

/**
 * Quita un pago de la lista mirando `month`. Si nunca se hizo, se borra. Si ya
 * se hizo algún mes, deja de aparecer desde `month` (o desde el mes siguiente al
 * último en que se hizo: ver `archiveMonth`) y los meses hechos quedan como están.
 * @returns {Promise<'deleted'|'archived'>}
 */
export const removeMonthlyPayment = (id, month) => {
  requireMonth(month);
  return runInTransaction(PAYMENT_HISTORY_STORES, async (tx) => {
    const payment = await requirePayment(tx, id);
    const store = tx.objectStore(PAYMENTS_STORE);
    const transactions = await tx.objectStore('transactions').getAll();
    if (!hasHistory(payment, transactions)) {
      await store.delete(id);
      return DELETED;
    }
    await store.put({ ...payment, archivedFrom: archiveMonth(payment, transactions, month) });
    return ARCHIVED;
  });
};

/**
 * Sube o baja un pago un lugar entre los que aparecen en `month`. En el borde
 * de la lista no hace nada.
 * @param {number} id
 * @param {-1|1} direction MOVE_UP o MOVE_DOWN
 * @param {string} month 'YYYY-MM'
 */
export const moveMonthlyPayment = (id, direction, month) => {
  requireMonth(month);
  return runInTransaction(PAYMENT_ONLY, async (tx) => {
    const store = tx.objectStore(PAYMENTS_STORE);
    const sorted = (await store.getAll()).sort(
      (a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || a.id - b.id,
    );
    const visible = sorted.filter((payment) => isActiveIn(payment, month));
    const position = visible.findIndex((payment) => payment.id === id);
    const neighbor = visible[position + direction];
    if (position === -1 || !neighbor) return;
    const from = sorted.indexOf(visible[position]);
    const to = sorted.indexOf(neighbor);
    const reordered = sorted.map((payment, index) => {
      if (index === from) return sorted[to];
      return index === to ? sorted[from] : payment;
    });
    // Se numeran todos de nuevo: así dos pagos con el mismo orden también se mueven.
    for (const [index, payment] of reordered.entries()) {
      if (payment.order !== index + 1) await store.put({ ...payment, order: index + 1 });
    }
  });
};

// ---------------------------------------------------------------------------
// Hacer un pago: registrarlo con su movimiento, o solo marcarlo
// ---------------------------------------------------------------------------

const movementFields = (payment, movement) => ({
  amount: movement.amount,
  description: String(movement.description || '').trim() || payment.name,
  date: movement.date,
});

/**
 * Registra el pago de ese mes con un gasto o una transferencia: guarda el
 * movimiento vinculado al pago, mueve los saldos, quita la marca si la había y
 * deja recordado con qué se registró. Todo junto, o nada.
 * @param {number} paymentId
 * @param {string} month 'YYYY-MM': el mes de la lista, que puede no ser el de la fecha
 * @param {object} movement gasto `{ type: 'expense', amount, date, accountId, subaccountId, categoryId, description }`
 *   o transferencia `{ type: 'transfer', amount, date, fromAccountId, fromSubaccountId, toAccountId, toSubaccountId, description }`
 * @returns {Promise<number>} id del movimiento creado
 */
export const registerMonthlyPayment = (paymentId, month, movement) => {
  requireMonth(month);
  if (!MOVEMENT_TYPES.includes(movement?.type)) throw new BusinessRuleError('El pago se registra como gasto o como transferencia');
  if (!(Number.isInteger(movement.amount) && movement.amount > 0)) throw new BusinessRuleError(MISSING_AMOUNT);
  return runInTransaction(REGISTER_STORES, async (tx) => {
    const payment = await requirePayment(tx, paymentId);
    const transactions = await tx.objectStore('transactions').getAll();
    if (movementOf(transactions, paymentId, month)) throw new BusinessRuleError(ALREADY_REGISTERED);

    const link = { monthlyPaymentId: paymentId, paymentMonth: month };
    const fields = movementFields(payment, movement);
    const stored =
      movement.type === 'transfer'
        ? await insertTransfer(
            tx,
            {
              ...fields,
              fromAccountId: movement.fromAccountId,
              toAccountId: movement.toAccountId,
              fromSubaccountId: movement.fromSubaccountId ?? null,
              toSubaccountId: movement.toSubaccountId ?? null,
            },
            link,
          )
        : await insertTransaction(tx, {
            type: 'expense',
            ...fields,
            accountId: movement.accountId,
            categoryId: movement.categoryId ?? null,
            subaccountId: movement.subaccountId ?? null,
            ...link,
          });
    // Si la cuenta es de otra moneda, el error deshace también el movimiento.
    if (currencyOf(stored) !== currencyOf(payment)) throw new BusinessRuleError(DIFFERENT_CURRENCY);
    await tx
      .objectStore(PAYMENTS_STORE)
      .put({ ...withoutMark(payment, month), remembered: rememberedAfter(payment, stored) });
    return stored.id;
  });
};

/**
 * Deja el pago hecho en ese mes sin registrar ningún movimiento ("solo marcar").
 * @param {number} paymentId
 * @param {string} month 'YYYY-MM'
 * @param {number|null} amount lo pagado, para los totales del mes; null o inválido cuenta 0
 */
export const markMonthlyPayment = (paymentId, month, amount) => {
  requireMonth(month);
  const paid = Number.isInteger(amount) && amount > 0 ? amount : 0;
  return runInTransaction(PAYMENT_HISTORY_STORES, async (tx) => {
    const payment = await requirePayment(tx, paymentId);
    const transactions = await tx.objectStore('transactions').getAll();
    if (movementOf(transactions, paymentId, month)) throw new BusinessRuleError(ALREADY_REGISTERED);
    await tx.objectStore(PAYMENTS_STORE).put(withMark(payment, month, paid));
  });
};

/** Quita la marca de ese mes: el pago vuelve a quedar pendiente. */
export const unmarkMonthlyPayment = (paymentId, month) => {
  requireMonth(month);
  return runInTransaction(PAYMENT_ONLY, async (tx) => {
    const payment = await requirePayment(tx, paymentId);
    await tx.objectStore(PAYMENTS_STORE).put(withoutMark(payment, month));
  });
};

// ---------------------------------------------------------------------------
// Ajustes: colores de grupo y "Disponible inicial"
// ---------------------------------------------------------------------------

/** @returns {Promise<{ groupColors: Record<string, string>, budgets: { month: string, amount: number }[] }>} */
export const getPaymentSettings = async () => {
  const db = await getDB();
  const [colors, budgets] = await Promise.all([
    db.get(SETTINGS_STORE, GROUP_COLORS_KEY),
    db.get(SETTINGS_STORE, BUDGETS_KEY),
  ]);
  return { groupColors: sanitizeGroupColors(colors?.value), budgets: sanitizeBudgets(budgets?.value) };
};

/**
 * Define el "Disponible inicial" (en guaraníes) de ese mes. Vale también para
 * los meses siguientes hasta el próximo que se defina; los anteriores no cambian.
 * Con `amount` null, desde ese mes no hay disponible inicial.
 * @param {string} month 'YYYY-MM'
 * @param {number|null} amount
 */
export const savePaymentBudget = (month, amount) => {
  requireMonth(month);
  const isAmount = amount === null || (Number.isSafeInteger(amount) && amount >= 0);
  if (!isAmount) throw new BusinessRuleError('Escribe un monto para el disponible inicial');
  return runInTransaction(SETTINGS_ONLY, async (tx) => {
    const budgets = withBudget(await readSetting(tx, BUDGETS_KEY), month, amount);
    await tx.objectStore(SETTINGS_STORE).put({ key: BUDGETS_KEY, value: budgets });
    return budgets;
  });
};

// ---------------------------------------------------------------------------
// Traer la lista de la app "Pagos Mensuales"
// ---------------------------------------------------------------------------

/**
 * Agrega a la lista los pagos de un respaldo de "Pagos Mensuales". No reemplaza
 * nada: los que ya están y las cuotas de préstamos se saltean, así que traer el
 * mismo archivo dos veces no duplica. Los colores de grupo y el "Disponible
 * inicial" del archivo solo se usan donde todavía no hay uno propio.
 * @param {unknown} data contenido ya parseado del JSON
 * @returns {Promise<object>} lo que se hizo, con la forma de `planPagosImport`
 */
export const importPagosList = (data) => {
  const today = getLocalDate();
  const month = monthOf(today);
  return runInTransaction(IMPORT_STORES, async (tx) => {
    const store = tx.objectStore(PAYMENTS_STORE);
    const plan = planPagosImport(data, {
      today,
      payments: await store.getAll(),
      loans: await tx.objectStore('loans').getAll(),
      accounts: await tx.objectStore('accounts').getAll(),
      categories: await tx.objectStore('categories').getAll(),
    });
    const createdAt = getLocalDateTime();
    for (const item of plan.items) await store.add({ ...item, createdAt });

    const settings = tx.objectStore(SETTINGS_STORE);
    const colors = sanitizeGroupColors(await readSetting(tx, GROUP_COLORS_KEY));
    await settings.put({ key: GROUP_COLORS_KEY, value: { ...plan.groupColors, ...colors } });
    const budgets = sanitizeBudgets(await readSetting(tx, BUDGETS_KEY));
    // "Sin disponible inicial" elegido a propósito también es uno propio: no se pisa.
    const hasOwnBudget = budgets.some((budget) => budget.month <= month);
    if (plan.budget !== null && !hasOwnBudget) {
      await settings.put({ key: BUDGETS_KEY, value: withBudget(budgets, month, plan.budget) });
    }
    return plan;
  });
};
