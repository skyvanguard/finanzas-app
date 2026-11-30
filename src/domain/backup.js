// Validación de backups en la entrada: se revisa la forma completa antes de
// tocar la base de datos, para que un archivo roto nunca borre datos.

import { BusinessRuleError } from './errors';
import { accountIdsOf } from './ledger';
import { currencyOf, isCurrency } from './money';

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
  return { ...backup, settings };
};
