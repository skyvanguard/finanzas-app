import { openDB } from 'idb';
import { getLocalDateTime } from '../utils/dateHelpers';
import { APPLY, REVERT, accountIdsOf, applyTransaction, nextSubaccountId } from '../domain/ledger';
import { DATA_STORES, SETTINGS_STORE, parseBackup } from '../domain/backup';
import { DEFAULT_CURRENCY, currencyOf, isCurrency } from '../domain/money';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES } from './seedDefaults';

export const DB_NAME = 'finanzas-db';
export const DB_VERSION = 1;
// 1.2.0 agrega `currency` a cuentas, movimientos y préstamos (montos en unidad mínima).
export const EXPORT_VERSION = '1.2.0';

const ALL_STORES = [...DATA_STORES, SETTINGS_STORE];
const LEDGER_STORES = ['transactions', 'accounts'];
const BUNDLED_BACKUP_URL = '/backup-data.json';
const ACCOUNT_NOT_FOUND = 'Cuenta no encontrada';
const DIFFERENT_CURRENCY = 'Las cuentas deben ser de la misma moneda';

// Moneda pedida al crear una cuenta o préstamo: PYG si no se indica.
const currencyOrDefault = (currency) => {
  if (currency === undefined || currency === null || currency === '') return DEFAULT_CURRENCY;
  if (!isCurrency(currency)) throw new Error(`Moneda no soportada: ${currency}`);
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
const runInTransaction = async (storeNames, work) => {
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
// Siembra inicial, importar y recargar backup
// ---------------------------------------------------------------------------

const fetchBundledBackup = async () => {
  const response = await fetch(BUNDLED_BACKUP_URL);
  if (!response.ok) throw new Error('No se encontró el backup');
  return parseBackup(await response.json());
};

// Siembra solo una base vacía y sin inicializar; si otro arranque ya lo hizo,
// no hace nada. Así correrla dos veces da el mismo resultado.
const seedEmptyDatabase = (records) =>
  runInTransaction(ALL_STORES, async (tx) => {
    const initialized = await tx.objectStore(SETTINGS_STORE).get('initialized');
    const hasData =
      (await tx.objectStore('accounts').count()) > 0 || (await tx.objectStore('transactions').count()) > 0;
    if (!initialized?.value && !hasData) await addRecords(tx, records);
    await markInitialized(tx);
  });

// Primera carga: importa /backup-data.json, o crea datos por defecto si no hay
// backup descargable y válido. Si el backup existe pero no se puede guardar, el
// error se propaga sin marcar la base como inicializada, para reintentar en el
// próximo arranque en vez de quedarse para siempre con los datos por defecto.
export const seedInitialData = async (db) => {
  const initialized = await db.get(SETTINGS_STORE, 'initialized');
  if (initialized?.value) return;

  let backup;
  try {
    backup = await fetchBundledBackup();
  } catch (error) {
    console.log('No se encontró backup, creando datos iniciales...', error);
    await seedEmptyDatabase(parseBackup({ accounts: DEFAULT_ACCOUNTS, categories: DEFAULT_CATEGORIES }));
    return;
  }

  console.log('Cargando datos desde backup...');
  await seedEmptyDatabase(backup);
  console.log('Backup cargado exitosamente');
};

// Reemplaza todos los datos en una sola transacción. Con `replaceSettings`
// también reemplaza los ajustes; si no, conserva tema y fondo de pantalla.
const replaceAllData = (backup, { replaceSettings }) =>
  runInTransaction(ALL_STORES, async (tx) => {
    const storesToClear = replaceSettings ? ALL_STORES : DATA_STORES;
    for (const store of storesToClear) await tx.objectStore(store).clear();
    await addRecords(tx, backup);
    if (replaceSettings) {
      for (const setting of backup.settings) await tx.objectStore(SETTINGS_STORE).put(setting);
    }
    await markInitialized(tx);
  });

// Reemplaza TODOS los datos y ajustes por los del JSON recibido. Valida el
// archivo completo antes de borrar nada.
export const importData = async (jsonString) => {
  const backup = parseBackup(JSON.parse(jsonString));
  await replaceAllData(backup, { replaceSettings: true });
};

// Vuelve a cargar el backup incluido en la app. Lo descarga y valida antes de
// borrar nada, y conserva tema y fondo de pantalla.
export const reloadFromBackup = async () => {
  const backup = await fetchBundledBackup();
  await replaceAllData(backup, { replaceSettings: false });
  return true;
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
export const addAccount = async (account) => {
  const currency = currencyOrDefault(account.currency);
  const db = await getDB();
  return db.add('accounts', { ...account, currency, balance: account.balance || 0, createdAt: getLocalDateTime() });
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
      throw new Error('No se puede cambiar la moneda de una cuenta');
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

export const deleteSubaccount = async (accountId, subaccountId) => {
  await modifyAccount(accountId, (account) => {
    if (!account.subaccounts) return { account: null, result: undefined };
    const subaccounts = account.subaccounts.filter((sub) => sub.id !== subaccountId);
    return { account: { ...account, subaccounts }, result: undefined };
  });
};

export const deleteAccount = async (id) => {
  const db = await getDB();
  await db.delete('accounts', id);
};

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

export const deleteCategory = async (id) => {
  const db = await getDB();
  await db.delete('categories', id);
};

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
  if (!accountIdsOf(transaction).every((id) => accounts.has(id))) throw new Error(ACCOUNT_NOT_FOUND);
};

// Moneda de las cuentas (cargadas) que toca el movimiento. Si son de monedas
// distintas, el movimiento no es válido: nunca se convierte entre monedas.
const sharedCurrency = (accounts, transaction, fallback = DEFAULT_CURRENCY) => {
  const currencies = new Set(
    accountIdsOf(transaction)
      .filter((id) => accounts.has(id))
      .map((id) => currencyOf(accounts.get(id))),
  );
  if (currencies.size > 1) throw new Error(DIFFERENT_CURRENCY);
  return currencies.size === 1 ? [...currencies][0] : fallback;
};

const saveAccounts = async (tx, accounts) => {
  const store = tx.objectStore('accounts');
  for (const account of accounts.values()) await store.put(account);
};

// Guarda un ingreso o gasto y aplica el monto a la cuenta y a la subcuenta.
// La moneda del movimiento es siempre la de su cuenta.
export const addTransaction = (transaction) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const accounts = await loadAccounts(tx, [transaction]);
    requireAccounts(accounts, transaction);
    const currency = sharedCurrency(accounts, transaction);
    const id = await tx.objectStore('transactions').add({ ...transaction, currency, createdAt: getLocalDateTime() });
    await saveAccounts(tx, applyTransaction(accounts, transaction, APPLY));
    return id;
  });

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

// Revierte el efecto del movimiento en los saldos y lo borra. Las cuentas ya
// borradas se ignoran, así que se puede borrar historial viejo.
export const deleteTransaction = (id) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const transactions = tx.objectStore('transactions');
    const transaction = await transactions.get(id);
    if (!transaction) return;
    const accounts = await loadAccounts(tx, [transaction]);
    await saveAccounts(tx, applyTransaction(accounts, transaction, REVERT));
    await transactions.delete(id);
  });

// Revierte la versión guardada, aplica la editada ({ ...guardada, ...updates })
// y guarda el movimiento, todo junto. Si la edición lo pasa a otra cuenta, esa
// cuenta tiene que existir y ser de la misma moneda; la cuenta original puede
// estar borrada (historial).
export const updateTransaction = (id, updates) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const transactions = tx.objectStore('transactions');
    const previous = await transactions.get(id);
    if (!previous) return null;
    const currency = currencyOf(previous);
    const updated = { ...previous, ...updates, id: previous.id, currency };
    const accounts = await loadAccounts(tx, [previous, updated]);
    const previousIds = accountIdsOf(previous);
    const newIds = accountIdsOf(updated).filter((accountId) => !previousIds.includes(accountId));
    if (!newIds.every((accountId) => accounts.has(accountId))) throw new Error(ACCOUNT_NOT_FOUND);
    if (sharedCurrency(accounts, updated, currency) !== currency) throw new Error(DIFFERENT_CURRENCY);
    const reverted = applyTransaction(accounts, previous, REVERT);
    await saveAccounts(tx, applyTransaction(reverted, updated, APPLY));
    await transactions.put(updated);
    return updated;
  });

// Transferencia entre dos cuentas distintas (opcionalmente entre subcuentas).
// Devuelve el id del movimiento creado.
export const addTransfer = (transfer) =>
  runInTransaction(LEDGER_STORES, async (tx) => {
    const store = tx.objectStore('accounts');
    const fromAccount = await store.get(transfer.fromAccountId);
    const toAccount = await store.get(transfer.toAccountId);
    if (!fromAccount || !toAccount) throw new Error(ACCOUNT_NOT_FOUND);
    if (transfer.fromAccountId === transfer.toAccountId) throw new Error('Las cuentas deben ser diferentes');
    if (currencyOf(fromAccount) !== currencyOf(toAccount)) throw new Error(DIFFERENT_CURRENCY);

    const record = {
      type: 'transfer',
      amount: transfer.amount,
      currency: currencyOf(fromAccount),
      description: transfer.description || `Transferencia a ${toAccount.name}`,
      fromAccountId: transfer.fromAccountId,
      toAccountId: transfer.toAccountId,
      fromSubaccountId: transfer.fromSubaccountId || null,
      toSubaccountId: transfer.toSubaccountId || null,
      date: transfer.date,
      createdAt: getLocalDateTime(),
    };
    const id = await tx.objectStore('transactions').add(record);
    const accounts = new Map([
      [transfer.fromAccountId, fromAccount],
      [transfer.toAccountId, toAccount],
    ]);
    await saveAccounts(tx, applyTransaction(accounts, record, APPLY));
    return id;
  });

// ---------------------------------------------------------------------------
// Préstamos
// ---------------------------------------------------------------------------

export const getLoans = async () => {
  const db = await getDB();
  return db.getAll('loans');
};

// El préstamo tiene moneda (PYG por defecto); sus cuotas se pagan en esa moneda.
export const addLoan = async (loan) => {
  const currency = currencyOrDefault(loan.currency);
  const db = await getDB();
  return db.add('loans', { ...loan, currency, createdAt: getLocalDateTime() });
};

// Reemplaza solo los campos editables del préstamo (los que falten quedan en undefined).
export const editLoan = async (id, data) => {
  const db = await getDB();
  const loan = await db.get('loans', id);
  if (loan) {
    const updated = {
      ...loan,
      name: data.name,
      totalInstallments: data.totalInstallments,
      paidInstallments: data.paidInstallments,
      monthlyPayment: data.monthlyPayment,
      dueDay: data.dueDay,
      accountId: data.accountId,
    };
    await db.put('loans', updated);
    return updated;
  }
  return null;
};

// Paga la próxima cuota: registra el gasto en la cuenta elegida, lo descuenta
// y suma la cuota pagada, todo en una sola operación. Devuelve el id del gasto.
export const payLoanInstallment = (loanId, { accountId, subaccountId = null, date }) =>
  runInTransaction([...LEDGER_STORES, 'loans'], async (tx) => {
    const loans = tx.objectStore('loans');
    const loan = await loans.get(loanId);
    if (!loan) throw new Error('Préstamo no encontrado');
    if (loan.paidInstallments >= loan.totalInstallments) throw new Error('El préstamo ya está pagado');

    const currency = currencyOf(loan);
    const payment = {
      type: 'expense',
      amount: loan.monthlyPayment,
      currency,
      description: `Cuota ${loan.paidInstallments + 1}/${loan.totalInstallments} - ${loan.name}`,
      accountId,
      subaccountId,
      categoryId: null,
      date,
    };
    const accounts = await loadAccounts(tx, [payment]);
    requireAccounts(accounts, payment);
    if (sharedCurrency(accounts, payment) !== currency) {
      throw new Error('La cuenta debe ser de la misma moneda que el préstamo');
    }
    const id = await tx.objectStore('transactions').add({ ...payment, createdAt: getLocalDateTime() });
    await saveAccounts(tx, applyTransaction(accounts, payment, APPLY));
    await loans.put({ ...loan, paidInstallments: loan.paidInstallments + 1 });
    return id;
  });

export const deleteLoan = async (id) => {
  const db = await getDB();
  await db.delete('loans', id);
};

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
