// Validación de backups en la entrada: se revisa la forma completa antes de
// tocar la base de datos, para que un archivo roto nunca borre datos.

import { BusinessRuleError } from './errors';
import { accountIdsOf } from './ledger';
import { LOAN_SCHEDULE_KEY, isMonth, withoutLoanLink, withoutNextDueMonth } from './loanSchedule';
import { currencyOf, isCurrency } from './money';
import { safeHexColor } from '../utils/safeColor';

export const DATA_STORES = ['accounts', 'categories', 'transactions', 'loans', 'incomes'];
export const SETTINGS_STORE = 'settings';
// Registros que pueden traer `currency`; si la traen, tiene que ser conocida.
const STORES_WITH_CURRENCY = ['accounts', 'transactions', 'loans'];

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

// true si el backup lo escribió una app que ya manejaba esos datos. Sin versión
// reconocible se toma por un backup anterior.
const hasLoanSchedule = (version) => {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) return false;
  const parts = version.split('.').map(Number);
  const firstDifferent = parts.findIndex((part, index) => part !== LOAN_SCHEDULE_SINCE[index]);
  return firstDifferent === -1 || parts[firstDifferent] > LOAN_SCHEDULE_SINCE[firstDifferent];
};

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

/**
 * Devuelve el backup con todas las listas presentes (vacías si faltan) o lanza
 * un error que explica qué está mal.
 * @param {unknown} data contenido ya parseado del JSON
 * @returns {{ accounts: object[], categories: object[], transactions: object[], loans: object[], incomes: object[], settings: object[] }}
 */
export const parseBackup = (data) => {
  if (!isRecord(data)) throw new BusinessRuleError('El backup no es válido: no es un objeto JSON');
  // Un JSON de otra cosa (p. ej. `{}`) no debe tomarse como "backup vacío" y borrar todo.
  if (!DATA_STORES.some((store) => store in data)) {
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
  return {
    ...backup,
    accounts: backup.accounts.map(withSafeAccountColors),
    categories: backup.categories.map(withSafeColor),
    transactions: loanSchedule.transactions,
    loans: loanSchedule.loans,
    settings: loanSchedule.settings.map(withSafeThemeColors).map(withSafeWallpaper),
  };
};
