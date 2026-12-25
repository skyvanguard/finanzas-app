// Validación de backups en la entrada: se revisa la forma completa antes de
// tocar la base de datos, para que un archivo roto nunca borre datos.

import { BusinessRuleError } from './errors';
import { accountIdsOf } from './ledger';
import { LOAN_SCHEDULE_KEY, isMonth, withoutLoanLink, withoutNextDueMonth } from './loanSchedule';
import { currencyOf, isCurrency } from './money';
import {
  BUDGETS_KEY,
  GROUP_COLORS_KEY,
  isMonthlyPaymentMovement,
  sanitizeBudgets,
  sanitizeGroupColors,
  sanitizePayment,
  withExistingRemembered,
  withoutPaymentLink,
} from './monthlyPayments';
import { safeHexColor } from '../utils/safeColor';

// Las listas que tuvo la app desde el principio: un archivo sin ninguna de ellas
// no es un backup.
const CORE_STORES = ['accounts', 'categories', 'transactions', 'loans', 'incomes'];
export const PAYMENTS_STORE = 'monthlyPayments';
export const DATA_STORES = [...CORE_STORES, PAYMENTS_STORE];
export const SETTINGS_STORE = 'settings';
// Registros que pueden traer `currency`; si la traen, tiene que ser conocida.
const STORES_WITH_CURRENCY = ['accounts', 'transactions', 'loans', PAYMENTS_STORE];

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const recordsOf = (data, store) => {
  const records = data[store] || [];
  if (!Array.isArray(records)) {
    throw new BusinessRuleError(`El backup no es válido: "${store}" no es una lista`);
  }
  if (!records.every(isRecord)) {
    throw new BusinessRuleError(`El backup no es válido: hay registros inválidos en "${store}"`);
  }
  return records;
};

// Cada movimiento tiene que estar en la moneda de sus cuentas (las que siguen en
// el backup; las borradas son historial y no se pueden comprobar).
const assertCurrenciesMatchAccounts = ({ accounts, transactions }) => {
  const currencyById = new Map(accounts.map((account) => [account.id, currencyOf(account)]));
  const mismatch = transactions.find((transaction) =>
    accountIdsOf(transaction)
      .filter((id) => currencyById.has(id))
      .some((id) => currencyById.get(id) !== currencyOf(transaction)),
  );
  if (mismatch) {
    throw new BusinessRuleError(`El backup no es válido: el movimiento ${mismatch.id} no está en la moneda de su cuenta`);
  }
};

// Los colores terminan en estilos (fondos, variables CSS). Si un archivo trae
// algo que no es #rrggbb -por ejemplo una url(...), que el navegador saldría a
// pedir- se reemplaza acá, en la entrada, para que nunca llegue a la pantalla.
const FALLBACK_COLOR = '#8b5cf6';
const THEME_KEY = 'theme';

const withSafeColor = (record) =>
  'color' in record ? { ...record, color: safeHexColor(record.color, FALLBACK_COLOR) } : record;

const withSafeAccountColors = (account) => {
  const safe = withSafeColor(account);
  if (!Array.isArray(account.subaccounts)) return safe;
  return { ...safe, subaccounts: account.subaccounts.map((sub) => (isRecord(sub) ? withSafeColor(sub) : sub)) };
};

// El fondo de pantalla se usa como src de una imagen y su brillo dentro de un
// estilo. Solo se acepta una imagen incrustada (data:image/...), nunca una
// dirección que el navegador saldría a pedir, y un brillo numérico acotado.
const WALLPAPER_KEY = 'wallpaper';
const EMBEDDED_IMAGE = /^data:image\//;
const BRIGHTNESS = { min: 10, max: 100, fallback: 50 };

const safeBrightness = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(BRIGHTNESS.max, Math.max(BRIGHTNESS.min, value))
    : BRIGHTNESS.fallback;

const withSafeWallpaper = (setting) => {
  if (setting.key !== WALLPAPER_KEY) return setting;
  const { image, brightness } = isRecord(setting.value) ? setting.value : {};
  return {
    ...setting,
    value: {
      image: typeof image === 'string' && EMBEDDED_IMAGE.test(image) ? image : null,
      brightness: safeBrightness(brightness),
    },
  };
};

const withSafeThemeColors = (setting) => {
  if (setting.key !== THEME_KEY || !isRecord(setting.value)) return setting;
  const colors = Object.entries(setting.value).map(([name, color]) => [name, safeHexColor(color, FALLBACK_COLOR)]);
  return { ...setting, value: Object.fromEntries(colors) };
};

// --- Préstamos: vínculo de cada pago (`loanId`) y mes de la próxima cuota ---

// Primer formato de backup que trae esos dos datos.
const LOAN_SCHEDULE_SINCE = [1, 3, 0];
const VERSION_PATTERN = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;

// true si el backup es de ese formato o de uno posterior. Sin versión
// reconocible se toma por un backup anterior.
const isFormatAtLeast = (version, since) => {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) return false;
  const parts = version.split('.').map(Number);
  const firstDifferent = parts.findIndex((part, index) => part !== since[index]);
  return firstDifferent === -1 || parts[firstDifferent] > since[firstDifferent];
};

// true si el backup lo escribió una app que ya manejaba esos datos.
const hasLoanSchedule = (version) => isFormatAtLeast(version, LOAN_SCHEDULE_SINCE);

// Un `loanId` se usa como clave para buscar el préstamo al borrar el pago: solo
// se conserva si es el id de un préstamo del backup. Uno que apunta a un
// préstamo que ya no está le devolvería la cuota al que reciba ese id después.
const withSafeLoanLink = (loanIds) => (transaction) =>
  'loanId' in transaction && !loanIds.has(transaction.loanId) ? withoutLoanLink(transaction) : transaction;

// Un `nextDueMonth` entra en cuentas de fechas: si no es un mes 'YYYY-MM', se quita.
const withSafeNextDueMonth = (loan) =>
  'nextDueMonth' in loan && !isMonth(loan.nextDueMonth) ? withoutNextDueMonth(loan) : loan;

// Un backup de un formato anterior puede traer estos datos si antes pasó por
// esta versión, pero la app que lo escribió no los mantenía (pagar una cuota
// ahí no vincula el pago ni adelanta el vencimiento). Se descartan, junto con la
// marca de la carga única, para que al importar se deduzcan otra vez.
const withoutLoanSchedule = ({ transactions, loans, settings }) => ({
  transactions: transactions.map((transaction) => ('loanId' in transaction ? withoutLoanLink(transaction) : transaction)),
  loans: loans.map((loan) => ('nextDueMonth' in loan ? withoutNextDueMonth(loan) : loan)),
  settings: settings.filter((setting) => setting.key !== LOAN_SCHEDULE_KEY),
});

const withSafeLoanSchedule = ({ transactions, loans, settings }, version) => {
  if (!hasLoanSchedule(version)) return withoutLoanSchedule({ transactions, loans, settings });
  const loanIds = new Set(loans.map((loan) => loan.id).filter(Number.isInteger));
  return {
    transactions: transactions.map(withSafeLoanLink(loanIds)),
    loans: loans.map(withSafeNextDueMonth),
    settings,
  };
};

// --- Pagos del mes: la lista y el vínculo de cada movimiento con su pago ---

// Primer formato de backup que trae la lista de pagos del mes.
const MONTHLY_PAYMENTS_SINCE = [1, 4, 0];
const PAYMENT_SETTINGS = new Map([
  [GROUP_COLORS_KEY, sanitizeGroupColors],
  [BUDGETS_KEY, sanitizeBudgets],
]);
const PAYMENT_MOVEMENT_TYPES = ['expense', 'transfer'];

const hasPaymentLink = (transaction) => 'monthlyPaymentId' in transaction || 'paymentMonth' in transaction;

// El vínculo decide qué pago queda hecho en qué mes: solo se conserva entero,
// en un gasto o una transferencia, y si apunta a un pago del backup que es de
// la misma moneda que el movimiento.
const withSafePaymentLink = (paymentsById) => (transaction) => {
  if (!hasPaymentLink(transaction)) return transaction;
  const payment = paymentsById.get(transaction.monthlyPaymentId);
  const isSound =
    isMonthlyPaymentMovement(transaction) &&
    payment !== undefined &&
    currencyOf(payment) === currencyOf(transaction) &&
    PAYMENT_MOVEMENT_TYPES.includes(transaction.type);
  return isSound ? transaction : withoutPaymentLink(transaction);
};

// Un id más grande que esto deja trabado el generador de claves de IndexedDB, y
// después ya no se puede agregar ningún pago.
const MAX_PAYMENT_ID = 2 ** 31;
const hasPaymentId = (payment) => Number.isInteger(payment.id);

// El id es la clave del pago: si no es un entero positivo razonable se quita y la base le da uno.
const withSafePaymentId = (payment) => {
  if (hasPaymentId(payment) && payment.id > 0 && payment.id <= MAX_PAYMENT_ID) return payment;
  const { id: _removed, ...rest } = payment;
  return rest;
};

// Primero los que traen id: si uno sin id se guardara antes, la base podría
// darle el id de otro que viene después en el archivo.
const explicitIdsFirst = (payments) => [
  ...payments.filter(hasPaymentId),
  ...payments.filter((payment) => !hasPaymentId(payment)),
];

const withSafePaymentSetting = (setting) =>
  PAYMENT_SETTINGS.has(setting.key) ? { ...setting, value: PAYMENT_SETTINGS.get(setting.key)(setting.value) } : setting;

// Un backup de un formato anterior no trae la lista. Si sus movimientos traen el
// vínculo (porque antes pasaron por esta versión), apunta a pagos que el archivo
// no tiene: se quita, junto con los ajustes de los pagos.
const withoutMonthlyPayments = ({ transactions, settings }) => ({
  monthlyPayments: [],
  transactions: transactions.map((transaction) =>
    hasPaymentLink(transaction) ? withoutPaymentLink(transaction) : transaction,
  ),
  settings: settings.filter((setting) => !PAYMENT_SETTINGS.has(setting.key)),
});

const withSafeMonthlyPayments = (backup, hasMonthlyPayments) => {
  if (!hasMonthlyPayments) return withoutMonthlyPayments(backup);
  const monthlyPayments = explicitIdsFirst(
    backup.monthlyPayments
      .map(sanitizePayment)
      .map(withSafePaymentId)
      .map((payment) => withExistingRemembered(payment, backup.accounts, backup.categories)),
  );
  const paymentsById = new Map(monthlyPayments.filter(hasPaymentId).map((payment) => [payment.id, payment]));
  return {
    monthlyPayments,
    transactions: backup.transactions.map(withSafePaymentLink(paymentsById)),
    settings: backup.settings.map(withSafePaymentSetting),
  };
};

/**
 * Devuelve el backup con todas las listas presentes (vacías si faltan) o lanza
 * un error que explica qué está mal.
 * `hasMonthlyPayments` dice si el archivo es de un formato que ya trae los pagos
 * del mes; si no, quien importa conserva los que tenga.
 * @param {unknown} data contenido ya parseado del JSON
 * @returns {{ accounts: object[], categories: object[], transactions: object[], loans: object[], incomes: object[], monthlyPayments: object[], settings: object[], hasMonthlyPayments: boolean }}
 */
export const parseBackup = (data) => {
  if (!isRecord(data)) throw new BusinessRuleError('El backup no es válido: no es un objeto JSON');
  // Un JSON de otra cosa (p. ej. `{}`) no debe tomarse como "backup vacío" y borrar todo.
  if (!CORE_STORES.some((store) => store in data)) {
    throw new BusinessRuleError('El backup no es válido: no tiene datos de cuentas, movimientos ni categorías');
  }

  const backup = Object.fromEntries(DATA_STORES.map((store) => [store, recordsOf(data, store)]));
  for (const store of STORES_WITH_CURRENCY) {
    const unknown = backup[store].find((record) => record.currency !== undefined && !isCurrency(record.currency));
    if (unknown) throw new BusinessRuleError(`El backup no es válido: moneda desconocida "${unknown.currency}" en "${store}"`);
  }
  assertCurrenciesMatchAccounts(backup);
  const settings = recordsOf(data, SETTINGS_STORE);
  if (!settings.every((setting) => typeof setting.key === 'string')) {
    throw new BusinessRuleError('El backup no es válido: hay ajustes sin "key"');
  }
  const loanSchedule = withSafeLoanSchedule(
    { transactions: backup.transactions, loans: backup.loans, settings },
    data.version,
  );
  const hasMonthlyPayments = isFormatAtLeast(data.version, MONTHLY_PAYMENTS_SINCE);
  const payments = withSafeMonthlyPayments(
    { ...backup, transactions: loanSchedule.transactions, settings: loanSchedule.settings },
    hasMonthlyPayments,
  );
  return {
    ...backup,
    accounts: backup.accounts.map(withSafeAccountColors),
    categories: backup.categories.map(withSafeColor),
    transactions: payments.transactions,
    loans: loanSchedule.loans,
    monthlyPayments: payments.monthlyPayments,
    settings: payments.settings.map(withSafeThemeColors).map(withSafeWallpaper),
    hasMonthlyPayments,
  };
};
