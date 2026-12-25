import { openDB } from 'idb';
import { getLocalDate, getLocalDateTime } from '../utils/dateHelpers';
import {
  APPLY,
  REVERT,
  accountIdsOf,
  applyTransaction,
  minNewAccountId,
  nextSubaccountId,
  postingsFor,
} from '../domain/ledger';
import { NAMES_BACKFILLED_KEY, stampAccountNames, withAccountNames } from '../domain/accountNames';
import { DATA_STORES, PAYMENTS_STORE, SETTINGS_STORE, parseBackup } from '../domain/backup';
import {
  LOAN_SCHEDULE_KEY,
  addMonths,
  assumedNextDueMonth,
  inferNextDueMonth,
  isLoanPayment,
  isMonth,
  linkLoanPayments,
  nextDueMonthOf,
  paymentDescription,
  withoutLoanLink,
} from '../domain/loanSchedule';
import { DEFAULT_CURRENCY, currencyOf, isCurrency } from '../domain/money';
import {
  BUDGETS_KEY,
  GROUP_COLORS_KEY,
  isMonthlyPaymentMovement,
  unchangedBetween,
  withExistingRemembered,
  withoutRememberedAccount,
  withoutRememberedCategory,
} from '../domain/monthlyPayments';
import { BusinessRuleError } from '../domain/errors';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from './seedDefaults';

export const DB_NAME = 'finanzas-db';
// La versión 2 agrega el almacén `monthlyPayments` (los pagos del mes).
export const DB_VERSION = 2;
// 1.2.0 agrega `currency` a cuentas, movimientos y préstamos (montos en unidad mínima).
// 1.3.0 agrega `nextDueMonth` a los préstamos y `loanId` a los pagos de cuotas.
// 1.4.0 agrega la lista `monthlyPayments` y, en los movimientos que registran
// un pago del mes, `monthlyPaymentId` y `paymentMonth`.
export const EXPORT_VERSION = '1.4.0';

const ALL_STORES = [...DATA_STORES, SETTINGS_STORE];
const LEDGER_STORES = ['transactions', 'accounts'];
const ACCOUNT_STORES = [...LEDGER_STORES, PAYMENTS_STORE];
const CATEGORY_STORES = ['categories', PAYMENTS_STORE];
// Ajustes de los pagos del mes: se conservan junto con la lista cuando se
// importa un backup de un formato que todavía no la traía.
const PAYMENT_SETTING_KEYS = [GROUP_COLORS_KEY, BUDGETS_KEY];
const NAMES_STORES = [...LEDGER_STORES, SETTINGS_STORE];
const LOAN_STORES = [...LEDGER_STORES, 'loans'];
const LOAN_PAYMENT_STORES = ['transactions', 'loans'];
const SCHEDULE_STORES = ['transactions', 'loans', SETTINGS_STORE];
const ACCOUNT_NOT_FOUND = 'Cuenta no encontrada';
const DIFFERENT_CURRENCY = 'Las cuentas deben ser de la misma moneda';
const LOAN_PAYMENT_TYPE =
  'El pago de una cuota no puede cambiar de tipo. Si lo borras, la cuota vuelve a quedar pendiente en el préstamo.';
const MONTHLY_PAYMENT_TYPE =
  'Un pago del mes no puede pasar a ser un ingreso. Si lo borras, el pago vuelve a quedar pendiente.';

// Moneda pedida al crear una cuenta, un préstamo o un pago del mes: PYG si no se indica.
export const currencyOrDefault = (currency) => {
  if (currency === undefined || currency === null || currency === '') return DEFAULT_CURRENCY;
  if (!isCurrency(currency)) throw new BusinessRuleError(`Moneda no soportada: ${currency}`);
  return currency;
};

// ---------------------------------------------------------------------------
// Conexión y transacciones
// ---------------------------------------------------------------------------

// Se cachea la promesa (no la conexión) para que dos pedidos simultáneos
// compartan una sola apertura.
let dbPromise = null;

const createStores = (db) => {
  if (!db.objectStoreNames.contains('accounts')) {
    const store = db.createObjectStore('accounts', { keyPath: 'id', autoIncrement: true });
    store.createIndex('name', 'name');
    store.createIndex('type', 'type');
  }
  if (!db.objectStoreNames.contains('categories')) {
    const store = db.createObjectStore('categories', { keyPath: 'id', autoIncrement: true });
    store.createIndex('name', 'name');
    store.createIndex('type', 'type');
  }
  if (!db.objectStoreNames.contains('transactions')) {
    const store = db.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true });
    store.createIndex('date', 'date');
    store.createIndex('accountId', 'accountId');
    store.createIndex('categoryId', 'categoryId');
    store.createIndex('type', 'type');
  }
  if (!db.objectStoreNames.contains('loans')) {
    const store = db.createObjectStore('loans', { keyPath: 'id', autoIncrement: true });
    store.createIndex('name', 'name');
    store.createIndex('dueDay', 'dueDay');
  }
  if (!db.objectStoreNames.contains('incomes')) {
    const store = db.createObjectStore('incomes', { keyPath: 'id', autoIncrement: true });
    store.createIndex('name', 'name');
    store.createIndex('isFixed', 'isFixed');
  }
  if (!db.objectStoreNames.contains(PAYMENTS_STORE)) {
    db.createObjectStore(PAYMENTS_STORE, { keyPath: 'id', autoIncrement: true });
  }
  if (!db.objectStoreNames.contains(SETTINGS_STORE)) {
    db.createObjectStore(SETTINGS_STORE, { keyPath: 'key' });
  }
};

export const initDB = () => {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, { upgrade: createStores }).catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
};

export const getDB = () => initDB();

const abortIfActive = (tx) => {
  try {
    tx.abort();
  } catch {
    // Ya terminó, o IndexedDB la abortó sola por el pedido que falló.
  }
};

// Ejecuta `work` en una sola transacción: o se guarda todo o no se guarda nada.
// `work` solo puede esperar pedidos de esa transacción (nada de fetch adentro).
// Se exporta para los otros módulos de `src/db/`; los componentes no la usan.
export const runInTransaction = async (storeNames, work) => {
  const db = await getDB();
  const tx = db.transaction(storeNames, 'readwrite');
  // El rechazo de tx.done se propaga por el await de abajo; esto solo evita
  // el aviso de promesa sin manejar cuando la transacción se aborta.
  tx.done.catch(() => {});
  try {
    const result = await work(tx);
    await tx.done;
    return result;
  } catch (error) {
    abortIfActive(tx);
    throw error;
  }
};

const markInitialized = (tx) => tx.objectStore(SETTINGS_STORE).put({ key: 'initialized', value: true });

const addRecords = async (tx, records) => {
  for (const store of DATA_STORES) {
    for (const record of records[store]) await tx.objectStore(store).add(record);
  }
};

// ---------------------------------------------------------------------------
// Nombres de cuenta guardados en los movimientos
// ---------------------------------------------------------------------------

// Escribe los nombres actuales de `accounts` (y de sus subcuentas) en los
// movimientos que las usan, y guarda solo los que cambian. `isAffected` limita
// a qué movimientos; con `onlyMissing` no se pisan los nombres ya guardados.
const stampNames = async (tx, accounts, { onlyMissing = false, isAffected = () => true } = {}) => {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));
  const store = tx.objectStore('transactions');
  for (const transaction of await store.getAll()) {
    if (!isAffected(transaction)) continue;
    const stamped = stampAccountNames(transaction, accountsById, { onlyMissing });
    if (stamped !== transaction) await store.put(stamped);
  }
};

// Carga única dentro de `tx` (cuentas, movimientos y ajustes): completa los
// nombres que faltan de las cuentas que existen y deja la marca. Con la marca
// puesta no hace nada.
const backfillNamesIn = async (tx) => {
  const settings = tx.objectStore(SETTINGS_STORE);
  if ((await settings.get(NAMES_BACKFILLED_KEY))?.value) return;
  await stampNames(tx, await tx.objectStore('accounts').getAll(), { onlyMissing: true });
  await settings.put({ key: NAMES_BACKFILLED_KEY, value: true });
};

// Los movimientos de antes de que la app guardara nombres no los tienen. Esto
// los completa una sola vez, sin tocar los que ya están guardados; los de
// cuentas ya borradas quedan como estén. Se puede llamar en cada arranque.
export const backfillAccountNames = async () => {
  const db = await getDB();
  const backfilled = await db.get(SETTINGS_STORE, NAMES_BACKFILLED_KEY);
  if (backfilled?.value) return;
  await runInTransaction(NAMES_STORES, backfillNamesIn);
};

// ---------------------------------------------------------------------------
// Préstamos de versiones anteriores: vínculo de cada pago y próxima cuota
// ---------------------------------------------------------------------------

// Carga única dentro de `tx` (movimientos, préstamos y ajustes). Vincula con su
// préstamo los pagos de cuotas que la app registró sin `loanId` y guarda en cada
// préstamo el mes de su próxima cuota, deducido de sus pagos. Con la marca
// puesta no hace nada.
const backfillLoanScheduleIn = async (tx, today) => {
  const settings = tx.objectStore(SETTINGS_STORE);
  if ((await settings.get(LOAN_SCHEDULE_KEY))?.value) return;
  const transactionStore = tx.objectStore('transactions');
  const loanStore = tx.objectStore('loans');
  const loans = await loanStore.getAll();
  const transactions = await transactionStore.getAll();

  const linked = linkLoanPayments(transactions, loans);
  for (const payment of linked) await transactionStore.put(payment);
  const linkedById = new Map(linked.map((payment) => [payment.id, payment]));
  const current = transactions.map((transaction) => linkedById.get(transaction.id) ?? transaction);

  for (const loan of loans) {
    if (isMonth(loan.nextDueMonth)) continue;
    const payments = current.filter((transaction) => transaction.loanId === loan.id);
    const nextDueMonth = inferNextDueMonth(loan, payments, today);
    await loanStore.put({ ...loan, nextDueMonth });
  }
  await settings.put({ key: LOAN_SCHEDULE_KEY, value: true });
};

// Los préstamos y pagos de antes de la versión 1.4.0 no tienen ni el vínculo ni
// el mes de la próxima cuota. Esto los completa una sola vez; se puede llamar en
// cada arranque.
export const backfillLoanSchedule = async () => {
  const db = await getDB();
  const backfilled = await db.get(SETTINGS_STORE, LOAN_SCHEDULE_KEY);
  if (backfilled?.value) return;
  const today = getLocalDate();
  await runInTransaction(SCHEDULE_STORES, (tx) => backfillLoanScheduleIn(tx, today));
};

// ---------------------------------------------------------------------------
// Siembra inicial, importar y exportar
// ---------------------------------------------------------------------------

// Siembra solo una base vacía y sin inicializar; si otro arranque ya lo hizo,
// no hace nada. Así correrla dos veces (p. ej. StrictMode) da el mismo resultado.
const seedEmptyDatabase = (records) =>
  runInTransaction(ALL_STORES, async (tx) => {
    const initialized = await tx.objectStore(SETTINGS_STORE).get('initialized');
    const hasData =
      (await tx.objectStore('accounts').count()) > 0 || (await tx.objectStore('transactions').count()) > 0;
    if (!initialized?.value && !hasData) await addRecords(tx, records);
    await markInitialized(tx);
  });

// Primera carga: una base vacía arranca con la cuenta Efectivo y categorías de
// ejemplo. La app nunca trae datos de nadie empaquetados (antes cargaba
// /backup-data.json): los datos propios entran solo con "Importar", desde un
// archivo que elige el usuario.
export const seedInitialData = async (db) => {
  const initialized = await db.get(SETTINGS_STORE, 'initialized');
  if (initialized?.value) return;
  await seedEmptyDatabase(parseBackup({ accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }));
};

// Ajustes de los pagos del mes que hay guardados (los que existan).
const readPaymentSettings = async (tx) => {
  const settings = tx.objectStore(SETTINGS_STORE);
  const stored = [];
  for (const key of PAYMENT_SETTING_KEYS) stored.push(await settings.get(key));
  return stored.filter(Boolean);
};

// Cuentas y categorías que hay guardadas, antes de reemplazarlas.
const readAccountsAndCategories = async (tx) => ({
  accounts: await tx.objectStore('accounts').getAll(),
  categories: await tx.objectStore('categories').getAll(),
});

// Los pagos del mes que se conservan en una importación pasan a convivir con
// las cuentas y categorías del archivo. Lo que recordaban solo sigue valiendo si
// en el archivo es lo mismo (mismo id y mismo nombre): un id que ahora es otra
// cuenta dejaría elegida la cuenta equivocada al registrar el pago.
const keepPaymentsWith = async (tx, backup, previous) => {
  const { accounts, categories } = unchangedBetween(previous, backup);
  const store = tx.objectStore(PAYMENTS_STORE);
  for (const payment of await store.getAll()) {
    await store.put(withExistingRemembered(payment, accounts, categories));
  }
};

// Reemplaza todos los datos y ajustes en una sola transacción. Los movimientos
// se guardan como vienen, con los nombres que traigan; si el backup no trae la
// marca de alguna de las cargas únicas (nombres de cuenta, préstamos), se
// completa ahí mismo.
// Un backup de un formato anterior a los pagos del mes no trae esa lista: la
// que hay se conserva, con sus colores y su "Disponible inicial", en vez de
// perderse sin aviso. Devuelve si pasó eso.
const replaceAllData = (backup) => {
  const today = getLocalDate();
  const keepsPayments = !backup.hasMonthlyPayments;
  return runInTransaction(ALL_STORES, async (tx) => {
    const keptSettings = keepsPayments ? await readPaymentSettings(tx) : [];
    const previous = keepsPayments ? await readAccountsAndCategories(tx) : null;
    const replaced = ALL_STORES.filter((store) => !(keepsPayments && store === PAYMENTS_STORE));
    for (const store of replaced) await tx.objectStore(store).clear();
    await addRecords(tx, backup);
    if (keepsPayments) await keepPaymentsWith(tx, backup, previous);
    const settings = tx.objectStore(SETTINGS_STORE);
    for (const setting of [...backup.settings, ...keptSettings]) await settings.put(setting);
    await markInitialized(tx);
    await backfillNamesIn(tx);
    await backfillLoanScheduleIn(tx, today);
    return { keptMonthlyPayments: keepsPayments && (await tx.objectStore(PAYMENTS_STORE).count()) > 0 };
  });
};

// Reemplaza TODOS los datos y ajustes por los del JSON recibido. Valida el
// archivo completo antes de borrar nada.
// Devuelve `{ keptMonthlyPayments }`: true si el archivo era de un formato sin
// pagos del mes y por eso se conservaron los que había.
export const importData = async (jsonString) => {
  let data;
  try {
    data = JSON.parse(jsonString);
  } catch {
    throw new BusinessRuleError('El archivo no es un backup válido (JSON)');
  }
  const backup = parseBackup(data);
  return replaceAllData(backup);
};

// Exporta todo leyendo en una sola transacción, para que saldos y movimientos
// salgan de la misma foto aunque haya una escritura en curso.
export const exportData = async () => {
  const db = await getDB();
  const tx = db.transaction(ALL_STORES, 'readonly');
  const lists = await Promise.all(ALL_STORES.map((store) => tx.objectStore(store).getAll()));
  await tx.done;
  const data = {
    ...Object.fromEntries(ALL_STORES.map((store, index) => [store, lists[index]])),
    exportDate: getLocalDateTime(),
    version: EXPORT_VERSION,
  };
  return JSON.stringify(data, null, 2);
};

// ---------------------------------------------------------------------------
// Cuentas y subcuentas
// ---------------------------------------------------------------------------

export const getAccounts = async () => {
  const db = await getDB();
  return db.getAll('accounts');
};

// La moneda se elige al crear la cuenta (PYG por defecto) y no cambia después.
// El id nunca repite el de una cuenta borrada que todavía usen movimientos o
// préstamos: la cuenta nueva heredaría ese historial y su nombre pisaría el
// guardado. IndexedDB puede proponer uno así en una base recién importada,
// porque solo cuenta los ids de las cuentas que quedan.
export const addAccount = async (account) => {
  const currency = currencyOrDefault(account.currency);
  const record = { ...account, currency, balance: account.balance || 0, createdAt: getLocalDateTime() };
  return runInTransaction([...LEDGER_STORES, 'loans'], async (tx) => {
    const accounts = tx.objectStore('accounts');
    const id = await accounts.add(record);
    const transactions = await tx.objectStore('transactions').getAll();
    const loans = await tx.objectStore('loans').getAll();
    const minId = minNewAccountId(transactions, loans);
    if (id >= minId) return id;
    await accounts.delete(id);
    return accounts.add({ ...record, id: minId });
  });
};

// Lee, cambia y guarda una cuenta en la misma transacción, para no pisar un
// saldo que otro movimiento haya actualizado en el medio. `change` recibe la
// cuenta guardada y devuelve { account, result }; sin cuenta devuelve null.
const modifyAccount = (id, change) =>
  runInTransaction(['accounts'], async (tx) => {
    const store = tx.objectStore('accounts');
    const stored = await store.get(id);
    if (!stored) return null;
    const { account, result } = change(stored);
    if (account) await store.put(account);
    return result;
  });

// Cambiar la moneda reinterpretaría saldos y movimientos, así que no se permite.
export const updateAccount = (id, updates) =>
  modifyAccount(id, (account) => {
    if (updates.currency !== undefined && updates.currency !== currencyOf(account)) {
      throw new BusinessRuleError('No se puede cambiar la moneda de una cuenta');
    }
    const updated = { ...account, ...updates };
    return { account: updated, result: updated };
  });

// Agrega una subcuenta y devuelve su id (local a la cuenta). El id nunca
// repite uno que todavía usen movimientos de subcuentas borradas.
export const addSubaccount = (accountId, subaccount) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const accounts = tx.objectStore('accounts');
    const account = await accounts.get(accountId);
    if (!account) return null;
    const id = nextSubaccountId(account, await tx.objectStore('transactions').getAll());
    const subaccounts = [...(account.subaccounts || []), { ...subaccount, id, createdAt: getLocalDateTime() }];
    await accounts.put({ ...account, subaccounts });
    return id;
  });

export const updateSubaccount = async (accountId, subaccountId, updates) =>
  (await modifyAccount(accountId, (account) => {
    const current = account.subaccounts?.find((sub) => sub.id === subaccountId);
    if (!current) return { account: null, result: null };
    const updated = { ...current, ...updates };
    const subaccounts = account.subaccounts.map((sub) => (sub.id === subaccountId ? updated : sub));
    return { account: { ...account, subaccounts }, result: updated };
  })) ?? null;

// Los pagos del mes recuerdan con qué cuenta, subdivisión y categoría se
// registraron la última vez. Cuando una de ellas se borra, se olvida ahí mismo:
// un id borrado puede volver a usarse, y el pago propondría la cuenta nueva sin
// que nadie la hubiera elegido.
const forgetInPayments = async (tx, forget) => {
  const store = tx.objectStore(PAYMENTS_STORE);
  for (const payment of await store.getAll()) {
    const updated = forget(payment);
    if (updated !== payment) await store.put(updated);
  }
};

// Borra la subcuenta. Los movimientos que la usan quedan como historial: en la
// misma operación se les escribe su nombre actual, para que se sigan leyendo.
export const deleteSubaccount = (accountId, subaccountId) =>
  runInTransaction(ACCOUNT_STORES, async (tx) => {
    const accounts = tx.objectStore('accounts');
    const account = await accounts.get(accountId);
    if (!account?.subaccounts) return;
    const usesSubaccount = (transaction) =>
      postingsFor(transaction).some(
        (posting) => posting.accountId === accountId && posting.subaccountId === subaccountId,
      );
    await stampNames(tx, [account], { isAffected: usesSubaccount });
    const subaccounts = account.subaccounts.filter((sub) => sub.id !== subaccountId);
    await accounts.put({ ...account, subaccounts });
    await forgetInPayments(tx, (payment) => withoutRememberedAccount(payment, accountId, subaccountId));
  });

// Borra la cuenta. Sus movimientos quedan como historial: en la misma operación
// se les escribe el nombre actual de la cuenta y de sus subcuentas.
export const deleteAccount = (id) =>
  runInTransaction(ACCOUNT_STORES, async (tx) => {
    const accounts = tx.objectStore('accounts');
    const account = await accounts.get(id);
    if (account) await stampNames(tx, [account]);
    await accounts.delete(id);
    await forgetInPayments(tx, (payment) => withoutRememberedAccount(payment, id));
  });

// ---------------------------------------------------------------------------
// Categorías
// ---------------------------------------------------------------------------

export const getCategories = async () => {
  const db = await getDB();
  return db.getAll('categories');
};

export const addCategory = async (category) => {
  const db = await getDB();
  return db.add('categories', { ...category, createdAt: getLocalDateTime() });
};

export const updateCategory = async (id, updates) => {
  const db = await getDB();
  const category = await db.get('categories', id);
  if (category) {
    const updated = { ...category, ...updates };
    await db.put('categories', updated);
    return updated;
  }
  return null;
};

export const deleteCategory = (id) =>
  runInTransaction(CATEGORY_STORES, async (tx) => {
    await tx.objectStore('categories').delete(id);
    await forgetInPayments(tx, (payment) => withoutRememberedCategory(payment, id));
  });

// ---------------------------------------------------------------------------
// Movimientos (ingresos, gastos y transferencias)
// ---------------------------------------------------------------------------

const isValidKey = (id) => id !== null && id !== undefined && !Number.isNaN(id);

// Lee las cuentas que tocan los movimientos; las que no existen quedan fuera.
const loadAccounts = async (tx, transactions) => {
  const store = tx.objectStore('accounts');
  const ids = [...new Set(transactions.flatMap(accountIdsOf))].filter(isValidKey);
  const accounts = new Map();
  for (const id of ids) {
    const account = await store.get(id);
    if (account) accounts.set(id, account);
  }
  return accounts;
};

// Un movimiento nuevo solo puede mover plata de cuentas que existen.
const requireAccounts = (accounts, transaction) => {
  if (!accountIdsOf(transaction).every((id) => accounts.has(id))) throw new BusinessRuleError(ACCOUNT_NOT_FOUND);
};

// Moneda de las cuentas (cargadas) que toca el movimiento. Si son de monedas
// distintas, el movimiento no es válido: nunca se convierte entre monedas.
const sharedCurrency = (accounts, transaction, fallback = DEFAULT_CURRENCY) => {
  const currencies = new Set(
    accountIdsOf(transaction)
      .filter((id) => accounts.has(id))
      .map((id) => currencyOf(accounts.get(id))),
  );
  if (currencies.size > 1) throw new BusinessRuleError(DIFFERENT_CURRENCY);
  return currencies.size === 1 ? [...currencies][0] : fallback;
};

const saveAccounts = async (tx, accounts) => {
  const store = tx.objectStore('accounts');
  for (const account of accounts.values()) await store.put(account);
};

// Guarda un ingreso o gasto dentro de `tx` (movimientos y cuentas) y aplica el
// monto a la cuenta y a la subcuenta. La moneda del movimiento es siempre la de
// su cuenta, y guarda el nombre que la cuenta y la subcuenta tienen en ese
// momento. Devuelve el movimiento guardado, con su id.
// Se exporta para los otros módulos de `src/db/`; los componentes usan `addTransaction`.
export const insertTransaction = async (tx, transaction) => {
  const accounts = await loadAccounts(tx, [transaction]);
  requireAccounts(accounts, transaction);
  const currency = sharedCurrency(accounts, transaction);
  const record = withAccountNames({ ...transaction, currency, createdAt: getLocalDateTime() }, accounts);
  const id = await tx.objectStore('transactions').add(record);
  await saveAccounts(tx, applyTransaction(accounts, transaction, APPLY));
  return { ...record, id };
};

// Guarda un ingreso o gasto. Devuelve el id del movimiento creado.
export const addTransaction = (transaction) =>
  runInTransaction(LEDGER_STORES, async (tx) => (await insertTransaction(tx, transaction)).id);

// Lista movimientos filtrados, del más reciente al más antiguo (desempata por createdAt).
export const getTransactions = async (filters = {}) => {
  const db = await getDB();
  let transactions = await db.getAll('transactions');

  if (filters.startDate) transactions = transactions.filter((tx) => tx.date >= filters.startDate);
  if (filters.endDate) transactions = transactions.filter((tx) => tx.date <= filters.endDate);
  if (filters.accountId) transactions = transactions.filter((tx) => tx.accountId === filters.accountId);
  if (filters.categoryId) transactions = transactions.filter((tx) => tx.categoryId === filters.categoryId);
  if (filters.type) transactions = transactions.filter((tx) => tx.type === filters.type);

  return transactions.sort((a, b) => {
    const dateDiff = new Date(b.date) - new Date(a.date);
    return dateDiff !== 0 ? dateDiff : new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });
};

// Si el movimiento es el pago de una cuota, se la devuelve al préstamo: una
// cuota pagada menos y el vencimiento un mes atrás. Si el préstamo ya se borró
// no hay nada que devolver.
const returnInstallment = async (tx, transaction, today) => {
  if (!isLoanPayment(transaction)) return;
  const loans = tx.objectStore('loans');
  const loan = await loans.get(transaction.loanId);
  if (!loan || !(loan.paidInstallments > 0)) return;
  await loans.put({
    ...loan,
    paidInstallments: loan.paidInstallments - 1,
    nextDueMonth: addMonths(nextDueMonthOf(loan, today), -1),
  });
};

// Revierte el efecto del movimiento en los saldos y lo borra. Las cuentas ya
// borradas se ignoran, así que se puede borrar historial viejo. Si era el pago
// de una cuota, la cuota vuelve a quedar pendiente en su préstamo.
export const deleteTransaction = (id) => {
  const today = getLocalDate();
  return runInTransaction(LOAN_STORES, async (tx) => {
    const transactions = tx.objectStore('transactions');
    const transaction = await transactions.get(id);
    if (!transaction) return;
    const accounts = await loadAccounts(tx, [transaction]);
    await saveAccounts(tx, applyTransaction(accounts, transaction, REVERT));
    await returnInstallment(tx, transaction, today);
    await transactions.delete(id);
  });
};

// Revierte la versión guardada, aplica la editada ({ ...guardada, ...updates })
// y guarda el movimiento, todo junto. Si la edición lo pasa a otra cuenta, esa
// cuenta tiene que existir y ser de la misma moneda; la cuenta original puede
// estar borrada (historial). Los nombres guardados se vuelven a leer de las
// cuentas que existen; los de cuentas o subcuentas borradas se conservan.
// El pago de una cuota sigue siendo un gasto de su préstamo: se le puede cambiar
// el monto, la fecha o la cuenta, pero no el tipo ni el préstamo.
// El movimiento que registra un pago del mes sigue registrando ese pago en ese
// mes, aunque cambie de fecha: puede pasar de gasto a transferencia y al revés,
// pero no a ingreso.
export const updateTransaction = (id, updates) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const transactions = tx.objectStore('transactions');
    const previous = await transactions.get(id);
    if (!previous) return null;
    const currency = currencyOf(previous);
    const paymentLink = isMonthlyPaymentMovement(previous)
      ? { monthlyPaymentId: previous.monthlyPaymentId, paymentMonth: previous.paymentMonth }
      : {};
    const edited = { ...previous, ...updates, id: previous.id, currency, loanId: previous.loanId, ...paymentLink };
    if (isLoanPayment(previous) && edited.type !== previous.type) throw new BusinessRuleError(LOAN_PAYMENT_TYPE);
    if (isMonthlyPaymentMovement(previous) && edited.type === 'income') {
      throw new BusinessRuleError(MONTHLY_PAYMENT_TYPE);
    }
    const accounts = await loadAccounts(tx, [previous, edited]);
    const previousIds = accountIdsOf(previous);
    const newIds = accountIdsOf(edited).filter((accountId) => !previousIds.includes(accountId));
    if (!newIds.every((accountId) => accounts.has(accountId))) throw new BusinessRuleError(ACCOUNT_NOT_FOUND);
    if (sharedCurrency(accounts, edited, currency) !== currency) throw new BusinessRuleError(DIFFERENT_CURRENCY);
    const updated = withAccountNames(edited, accounts, previous);
    const reverted = applyTransaction(accounts, previous, REVERT);
    await saveAccounts(tx, applyTransaction(reverted, updated, APPLY));
    await transactions.put(updated);
    return updated;
  });

// Guarda dentro de `tx` (movimientos y cuentas) una transferencia entre dos
// cuentas distintas (opcionalmente entre subcuentas), con los nombres de origen
// y destino. `link` son los campos que la vinculan con otra cosa (un pago del
// mes). Devuelve el movimiento guardado, con su id.
// Se exporta para los otros módulos de `src/db/`; los componentes usan `addTransfer`.
export const insertTransfer = async (tx, transfer, link = {}) => {
  const store = tx.objectStore('accounts');
  const fromAccount = await store.get(transfer.fromAccountId);
  const toAccount = await store.get(transfer.toAccountId);
  if (!fromAccount || !toAccount) throw new BusinessRuleError(ACCOUNT_NOT_FOUND);
  if (transfer.fromAccountId === transfer.toAccountId) throw new BusinessRuleError('Las cuentas deben ser diferentes');
  if (currencyOf(fromAccount) !== currencyOf(toAccount)) throw new BusinessRuleError(DIFFERENT_CURRENCY);

  const accounts = new Map([
    [transfer.fromAccountId, fromAccount],
    [transfer.toAccountId, toAccount],
  ]);
  const record = withAccountNames(
    {
      type: 'transfer',
      amount: transfer.amount,
      currency: currencyOf(fromAccount),
      description: transfer.description || `Transferencia a ${toAccount.name}`,
      fromAccountId: transfer.fromAccountId,
      toAccountId: transfer.toAccountId,
      fromSubaccountId: transfer.fromSubaccountId || null,
      toSubaccountId: transfer.toSubaccountId || null,
      date: transfer.date,
      ...link,
      createdAt: getLocalDateTime(),
    },
    accounts,
  );
  const id = await tx.objectStore('transactions').add(record);
  await saveAccounts(tx, applyTransaction(accounts, record, APPLY));
  return { ...record, id };
};

// Transferencia entre dos cuentas distintas. Devuelve el id del movimiento creado.
export const addTransfer = (transfer) =>
  runInTransaction(LEDGER_STORES, async (tx) => (await insertTransfer(tx, transfer)).id);

// ---------------------------------------------------------------------------
// Préstamos
// ---------------------------------------------------------------------------

export const getLoans = async () => {
  const db = await getDB();
  return db.getAll('loans');
};

// El préstamo tiene moneda (PYG por defecto); sus cuotas se pagan en esa moneda.
// Guarda el mes de su próxima cuota; si no se indica, el que resulta del día de
// vencimiento (este mes si todavía no pasó, y si pasó, el siguiente).
export const addLoan = async (loan) => {
  const currency = currencyOrDefault(loan.currency);
  const nextDueMonth = isMonth(loan.nextDueMonth)
    ? loan.nextDueMonth
    : assumedNextDueMonth(loan.dueDay, getLocalDate());
  const db = await getDB();
  return db.add('loans', { ...loan, currency, nextDueMonth, createdAt: getLocalDateTime() });
};

// Reemplaza solo los campos editables del préstamo (los que falten quedan en
// undefined), leyendo y guardando en una sola operación. El mes de la próxima
// cuota solo cambia si llega uno válido.
export const editLoan = (id, data) =>
  runInTransaction(['loans'], async (tx) => {
    const loans = tx.objectStore('loans');
    const loan = await loans.get(id);
    if (!loan) return null;
    const updated = {
      ...loan,
      name: data.name,
      totalInstallments: data.totalInstallments,
      paidInstallments: data.paidInstallments,
      monthlyPayment: data.monthlyPayment,
      dueDay: data.dueDay,
      accountId: data.accountId,
      ...(isMonth(data.nextDueMonth) ? { nextDueMonth: data.nextDueMonth } : {}),
    };
    await loans.put(updated);
    return updated;
  });

// Paga la próxima cuota: registra el gasto en la cuenta elegida (vinculado al
// préstamo con `loanId`), lo descuenta, suma la cuota pagada y pasa el
// vencimiento al mes siguiente, todo en una sola operación. Devuelve el id del gasto.
export const payLoanInstallment = (loanId, { accountId, subaccountId = null, date }) => {
  const today = getLocalDate();
  return runInTransaction(LOAN_STORES, async (tx) => {
    const loans = tx.objectStore('loans');
    const loan = await loans.get(loanId);
    if (!loan) throw new BusinessRuleError('Préstamo no encontrado');
    if (loan.paidInstallments >= loan.totalInstallments) throw new BusinessRuleError('El préstamo ya está pagado');

    const currency = currencyOf(loan);
    const payment = {
      type: 'expense',
      amount: loan.monthlyPayment,
      currency,
      description: paymentDescription(loan),
      accountId,
      subaccountId,
      categoryId: null,
      loanId: loan.id,
      date,
    };
    const accounts = await loadAccounts(tx, [payment]);
    requireAccounts(accounts, payment);
    if (sharedCurrency(accounts, payment) !== currency) {
      throw new BusinessRuleError('La cuenta debe ser de la misma moneda que el préstamo');
    }
    const record = withAccountNames({ ...payment, createdAt: getLocalDateTime() }, accounts);
    const id = await tx.objectStore('transactions').add(record);
    await saveAccounts(tx, applyTransaction(accounts, payment, APPLY));
    await loans.put({
      ...loan,
      paidInstallments: loan.paidInstallments + 1,
      nextDueMonth: addMonths(nextDueMonthOf(loan, today), 1),
    });
    return id;
  });
};

// Borra el préstamo y desvincula sus pagos, que quedan como gastos comunes. Si
// conservaran el `loanId`, borrar uno más adelante le devolvería la cuota a otro
// préstamo que hubiera recibido el mismo id (pasa al importar en otro teléfono).
export const deleteLoan = (id) =>
  runInTransaction(LOAN_PAYMENT_STORES, async (tx) => {
    const transactions = tx.objectStore('transactions');
    const payments = (await transactions.getAll()).filter((transaction) => transaction.loanId === id);
    for (const payment of payments) await transactions.put(withoutLoanLink(payment));
    await tx.objectStore('loans').delete(id);
  });

// ---------------------------------------------------------------------------
// Estadísticas
// ---------------------------------------------------------------------------

const emptyTotals = () => ({ income: 0, expenses: 0 });

const addToTotals = (totals, transaction) => {
  const amount = Number(transaction.amount) || 0;
  if (transaction.type === 'income') return { ...totals, income: totals.income + amount };
  if (transaction.type === 'expense') return { ...totals, expenses: totals.expenses + amount };
  return totals;
};

// Totales de ingresos y gastos del mes (`month` de 1 a 12), separados por
// moneda. PYG siempre aparece; otra moneda solo si tuvo ingresos o gastos.
export const getMonthlyStats = async (year, month) => {
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
  const transactions = await getTransactions({ startDate, endDate });
  const totals = transactions
    .filter((tx) => tx.type === 'income' || tx.type === 'expense')
    .reduce(
      (acc, tx) => {
        const currency = currencyOf(tx);
        return { ...acc, [currency]: addToTotals(acc[currency] ?? emptyTotals(), tx) };
      },
      { [DEFAULT_CURRENCY]: emptyTotals() },
    );
  const byCurrency = Object.fromEntries(
    Object.entries(totals).map(([currency, { income, expenses }]) => [
      currency,
      { income, expenses, balance: income - expenses },
    ]),
  );
  return { transactionCount: transactions.length, byCurrency };
};

// ---------------------------------------------------------------------------
// Ajustes: tema y fondo de pantalla
// ---------------------------------------------------------------------------

export const getTheme = async () => {
  const db = await getDB();
  const theme = await db.get(SETTINGS_STORE, 'theme');
  return theme?.value || { primary: '#8b5cf6', income: '#00d09c', expense: '#ff6b6b', transfer: '#8b5cf6' };
};

export const saveTheme = async (theme) => {
  const db = await getDB();
  await db.put(SETTINGS_STORE, { key: 'theme', value: theme });
  return theme;
};

export const getWallpaper = async () => {
  const db = await getDB();
  const wallpaper = await db.get(SETTINGS_STORE, 'wallpaper');
  return wallpaper?.value || { image: null, brightness: 50 };
};

export const saveWallpaper = async (wallpaper) => {
  const db = await getDB();
  await db.put(SETTINGS_STORE, { key: 'wallpaper', value: wallpaper });
  return wallpaper;
};
