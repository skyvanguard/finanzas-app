import { openDB } from 'idb';
import { getLocalDateTime } from '../utils/dateHelpers';

export const DB_NAME = 'finanzas-db';
export const DB_VERSION = 1;

// Conexión abierta, compartida por todo el módulo.
let dbInstance = null;

// ---------------------------------------------------------------------------
// Conexión e inicialización
// ---------------------------------------------------------------------------

export const initDB = async () => {
  if (dbInstance) return dbInstance;

  dbInstance = await openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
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
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    },
  });

  return dbInstance;
};

// Primera carga: intenta importar /backup-data.json; si no existe, crea datos por defecto.
export const seedInitialData = async (db) => {
  const initialized = await db.get('settings', 'initialized');
  if (initialized?.value) return;

  try {
    const response = await fetch('/backup-data.json');
    if (response.ok) {
      const backup = await response.json();
      console.log('Cargando datos desde backup...');
      for (const account of backup.accounts || []) await db.add('accounts', account);
      for (const category of backup.categories || []) await db.add('categories', category);
      for (const transaction of backup.transactions || []) await db.add('transactions', transaction);
      for (const loan of backup.loans || []) await db.add('loans', loan);
      for (const income of backup.incomes || []) await db.add('incomes', income);
      await db.put('settings', { key: 'initialized', value: true });
      console.log('Backup cargado exitosamente');
      return;
    }
  } catch {
    console.log('No se encontró backup, creando datos iniciales...');
  }

  const defaultAccounts = [
    { name: 'Efectivo', type: 'cash', balance: 0, color: '#00d09c', icon: 'banknote' },
  ];
  for (const account of defaultAccounts) await db.add('accounts', account);

  const expenseCategories = [
    { name: 'Alquiler', type: 'expense', icon: 'home', color: '#ef4444', isFixed: true },
    { name: 'Servicios', type: 'expense', icon: 'zap', color: '#f97316', isFixed: true },
    { name: 'Internet', type: 'expense', icon: 'wifi', color: '#f59e0b', isFixed: true },
    { name: 'Teléfono', type: 'expense', icon: 'smartphone', color: '#eab308', isFixed: true },
    { name: 'Supermercado', type: 'expense', icon: 'shopping-cart', color: '#22c55e', isFixed: false },
    { name: 'Transporte', type: 'expense', icon: 'car', color: '#14b8a6', isFixed: false },
    { name: 'Comida', type: 'expense', icon: 'utensils', color: '#f97316', isFixed: false },
    { name: 'Salud', type: 'expense', icon: 'heart', color: '#ec4899', isFixed: false },
    { name: 'Entretenimiento', type: 'expense', icon: 'tv', color: '#a855f7', isFixed: false },
    { name: 'Otros', type: 'expense', icon: 'more-horizontal', color: '#64748b', isFixed: false },
  ];
  const incomeCategories = [
    { name: 'Salario', type: 'income', icon: 'briefcase', color: '#22c55e', isFixed: true },
    { name: 'Freelance', type: 'income', icon: 'code', color: '#3b82f6', isFixed: false },
    { name: 'Ventas', type: 'income', icon: 'shopping-bag', color: '#10b981', isFixed: false },
    { name: 'Otros ingresos', type: 'income', icon: 'plus-circle', color: '#06b6d4', isFixed: false },
  ];
  for (const category of [...expenseCategories, ...incomeCategories]) {
    await db.add('categories', category);
  }

  await db.put('settings', { key: 'initialized', value: true });
};

export const getDB = async () => await initDB();

// ---------------------------------------------------------------------------
// Cuentas y subcuentas
// ---------------------------------------------------------------------------

export const getAccounts = async () => {
  const db = await getDB();
  return db.getAll('accounts');
};

export const addAccount = async (account) => {
  const db = await getDB();
  return db.add('accounts', { ...account, balance: account.balance || 0, createdAt: getLocalDateTime() });
};

export const updateAccount = async (id, updates) => {
  const db = await getDB();
  const account = await db.get('accounts', id);
  if (account) {
    const updated = { ...account, ...updates };
    await db.put('accounts', updated);
    return updated;
  }
  return null;
};

// Agrega una subcuenta dentro de la cuenta; devuelve el id nuevo (local a esa cuenta).
export const addSubaccount = async (accountId, subaccount) => {
  const db = await getDB();
  const account = await db.get('accounts', accountId);
  if (account) {
    if (!account.subaccounts) account.subaccounts = [];
    const newId =
      account.subaccounts.length > 0 ? Math.max(...account.subaccounts.map((sub) => sub.id)) + 1 : 1;
    account.subaccounts.push({ ...subaccount, id: newId, createdAt: getLocalDateTime() });
    await db.put('accounts', account);
    return newId;
  }
  return null;
};

export const updateSubaccount = async (accountId, subaccountId, updates) => {
  const db = await getDB();
  const account = await db.get('accounts', accountId);
  if (account && account.subaccounts) {
    const index = account.subaccounts.findIndex((sub) => sub.id === subaccountId);
    if (index !== -1) {
      account.subaccounts[index] = { ...account.subaccounts[index], ...updates };
      await db.put('accounts', account);
      return account.subaccounts[index];
    }
  }
  return null;
};

export const deleteSubaccount = async (accountId, subaccountId) => {
  const db = await getDB();
  const account = await db.get('accounts', accountId);
  if (account && account.subaccounts) {
    account.subaccounts = account.subaccounts.filter((sub) => sub.id !== subaccountId);
    await db.put('accounts', account);
  }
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
// Transacciones (ingresos, gastos y transferencias)
// ---------------------------------------------------------------------------

// Guarda un ingreso o gasto y aplica el monto al saldo de la cuenta y de la subcuenta.
// Cualquier tipo distinto de 'income' resta.
export const addTransaction = async (transaction) => {
  const db = await getDB();
  const id = await db.add('transactions', { ...transaction, createdAt: getLocalDateTime() });
  const account = await db.get('accounts', transaction.accountId);

  if (account) {
    const amount = Number(transaction.amount) || 0;
    account.balance = Number(account.balance) || 0;
    if (transaction.type === 'income') {
      account.balance += amount;
    } else {
      account.balance -= amount;
    }

    if (transaction.subaccountId && account.subaccounts) {
      const index = account.subaccounts.findIndex((sub) => sub.id === transaction.subaccountId);
      if (index !== -1) {
        account.subaccounts[index].allocated = Number(account.subaccounts[index].allocated) || 0;
        if (transaction.type === 'income') {
          account.subaccounts[index].allocated += amount;
        } else {
          account.subaccounts[index].allocated -= amount;
        }
      }
    }

    await db.put('accounts', account);
  }

  return id;
};

// Lista transacciones filtradas, de la más reciente a la más antigua
// (desempata por createdAt).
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

// Revierte el efecto de la transacción en los saldos y luego la borra.
export const deleteTransaction = async (id) => {
  const db = await getDB();
  const transaction = await db.get('transactions', id);

  if (transaction) {
    const amount = Number(transaction.amount) || 0;

    if (transaction.type === 'transfer') {
      const fromAccount = await db.get('accounts', transaction.fromAccountId);
      const toAccount = await db.get('accounts', transaction.toAccountId);

      if (fromAccount) {
        fromAccount.balance = (Number(fromAccount.balance) || 0) + amount;
        if (transaction.fromSubaccountId && fromAccount.subaccounts) {
          const index = fromAccount.subaccounts.findIndex((sub) => sub.id === transaction.fromSubaccountId);
          if (index !== -1) {
            fromAccount.subaccounts[index].allocated =
              (Number(fromAccount.subaccounts[index].allocated) || 0) + amount;
          }
        }
        await db.put('accounts', fromAccount);
      }

      if (toAccount) {
        toAccount.balance = (Number(toAccount.balance) || 0) - amount;
        if (transaction.toSubaccountId && toAccount.subaccounts) {
          const index = toAccount.subaccounts.findIndex((sub) => sub.id === transaction.toSubaccountId);
          if (index !== -1) {
            toAccount.subaccounts[index].allocated =
              (Number(toAccount.subaccounts[index].allocated) || 0) - amount;
          }
        }
        await db.put('accounts', toAccount);
      }
    } else {
      const account = await db.get('accounts', transaction.accountId);

      if (account) {
        account.balance = Number(account.balance) || 0;
        if (transaction.type === 'income') {
          account.balance -= amount;
        } else {
          account.balance += amount;
        }

        if (transaction.subaccountId && account.subaccounts) {
          const index = account.subaccounts.findIndex((sub) => sub.id === transaction.subaccountId);
          if (index !== -1) {
            account.subaccounts[index].allocated = Number(account.subaccounts[index].allocated) || 0;
            if (transaction.type === 'income') {
              account.subaccounts[index].allocated -= amount;
            } else {
              account.subaccounts[index].allocated += amount;
            }
          }
        }

        await db.put('accounts', account);
      }
    }

    await db.delete('transactions', id);
  }
};

// Revierte el efecto de la versión guardada, aplica el de la versión editada
// ({ ...guardada, ...updates }) y guarda la transacción.
export const updateTransaction = async (id, updates) => {
  const db = await getDB();
  const oldTransaction = await db.get('transactions', id);
  if (!oldTransaction) return null;

  // 1) Revertir la transacción original
  const oldAmount = Number(oldTransaction.amount) || 0;

  if (oldTransaction.type === 'transfer') {
    const fromAccount = await db.get('accounts', oldTransaction.fromAccountId);
    const toAccount = await db.get('accounts', oldTransaction.toAccountId);

    if (fromAccount) {
      fromAccount.balance = (Number(fromAccount.balance) || 0) + oldAmount;
      if (oldTransaction.fromSubaccountId && fromAccount.subaccounts) {
        const index = fromAccount.subaccounts.findIndex((sub) => sub.id === oldTransaction.fromSubaccountId);
        if (index !== -1) {
          fromAccount.subaccounts[index].allocated =
            (Number(fromAccount.subaccounts[index].allocated) || 0) + oldAmount;
        }
      }
      await db.put('accounts', fromAccount);
    }

    if (toAccount) {
      toAccount.balance = (Number(toAccount.balance) || 0) - oldAmount;
      if (oldTransaction.toSubaccountId && toAccount.subaccounts) {
        const index = toAccount.subaccounts.findIndex((sub) => sub.id === oldTransaction.toSubaccountId);
        if (index !== -1) {
          toAccount.subaccounts[index].allocated =
            (Number(toAccount.subaccounts[index].allocated) || 0) - oldAmount;
        }
      }
      await db.put('accounts', toAccount);
    }
  } else {
    const account = await db.get('accounts', oldTransaction.accountId);

    if (account) {
      account.balance = Number(account.balance) || 0;
      if (oldTransaction.type === 'income') {
        account.balance -= oldAmount;
      } else {
        account.balance += oldAmount;
      }

      if (oldTransaction.subaccountId && account.subaccounts) {
        const index = account.subaccounts.findIndex((sub) => sub.id === oldTransaction.subaccountId);
        if (index !== -1) {
          account.subaccounts[index].allocated = Number(account.subaccounts[index].allocated) || 0;
          if (oldTransaction.type === 'income') {
            account.subaccounts[index].allocated -= oldAmount;
          } else {
            account.subaccounts[index].allocated += oldAmount;
          }
        }
      }

      await db.put('accounts', account);
    }
  }

  // 2) Aplicar la transacción editada
  const newTransaction = { ...oldTransaction, ...updates };
  const newAmount = Number(newTransaction.amount) || 0;

  if (newTransaction.type === 'transfer') {
    const fromAccount = await db.get('accounts', newTransaction.fromAccountId);
    const toAccount = await db.get('accounts', newTransaction.toAccountId);

    if (fromAccount) {
      fromAccount.balance = (Number(fromAccount.balance) || 0) - newAmount;
      if (newTransaction.fromSubaccountId && fromAccount.subaccounts) {
        const index = fromAccount.subaccounts.findIndex((sub) => sub.id === newTransaction.fromSubaccountId);
        if (index !== -1) {
          fromAccount.subaccounts[index].allocated =
            (Number(fromAccount.subaccounts[index].allocated) || 0) - newAmount;
        }
      }
      await db.put('accounts', fromAccount);
    }

    if (toAccount) {
      toAccount.balance = (Number(toAccount.balance) || 0) + newAmount;
      if (newTransaction.toSubaccountId && toAccount.subaccounts) {
        const index = toAccount.subaccounts.findIndex((sub) => sub.id === newTransaction.toSubaccountId);
        if (index !== -1) {
          toAccount.subaccounts[index].allocated =
            (Number(toAccount.subaccounts[index].allocated) || 0) + newAmount;
        }
      }
      await db.put('accounts', toAccount);
    }
  } else {
    const account = await db.get('accounts', newTransaction.accountId);

    if (account) {
      account.balance = Number(account.balance) || 0;
      if (newTransaction.type === 'income') {
        account.balance += newAmount;
      } else {
        account.balance -= newAmount;
      }

      if (newTransaction.subaccountId && account.subaccounts) {
        const index = account.subaccounts.findIndex((sub) => sub.id === newTransaction.subaccountId);
        if (index !== -1) {
          account.subaccounts[index].allocated = Number(account.subaccounts[index].allocated) || 0;
          if (newTransaction.type === 'income') {
            account.subaccounts[index].allocated += newAmount;
          } else {
            account.subaccounts[index].allocated -= newAmount;
          }
        }
      }

      await db.put('accounts', account);
    }
  }

  await db.put('transactions', newTransaction);
  return newTransaction;
};

// Transferencia entre dos cuentas distintas (opcionalmente entre subcuentas).
// Devuelve el id de la transacción creada.
export const addTransfer = async (transfer) => {
  const db = await getDB();
  const fromAccount = await db.get('accounts', transfer.fromAccountId);
  const toAccount = await db.get('accounts', transfer.toAccountId);

  if (!fromAccount || !toAccount) throw new Error('Cuenta no encontrada');
  if (transfer.fromAccountId === transfer.toAccountId) throw new Error('Las cuentas deben ser diferentes');

  const id = await db.add('transactions', {
    type: 'transfer',
    amount: transfer.amount,
    description: transfer.description || `Transferencia a ${toAccount.name}`,
    fromAccountId: transfer.fromAccountId,
    toAccountId: transfer.toAccountId,
    fromSubaccountId: transfer.fromSubaccountId || null,
    toSubaccountId: transfer.toSubaccountId || null,
    date: transfer.date,
    createdAt: getLocalDateTime(),
  });
  const amount = Number(transfer.amount) || 0;

  fromAccount.balance = (Number(fromAccount.balance) || 0) - amount;
  toAccount.balance = (Number(toAccount.balance) || 0) + amount;

  if (transfer.fromSubaccountId && fromAccount.subaccounts) {
    const index = fromAccount.subaccounts.findIndex((sub) => sub.id === transfer.fromSubaccountId);
    if (index !== -1) {
      fromAccount.subaccounts[index].allocated = (Number(fromAccount.subaccounts[index].allocated) || 0) - amount;
    }
  }

  if (transfer.toSubaccountId && toAccount.subaccounts) {
    const index = toAccount.subaccounts.findIndex((sub) => sub.id === transfer.toSubaccountId);
    if (index !== -1) {
      toAccount.subaccounts[index].allocated = (Number(toAccount.subaccounts[index].allocated) || 0) + amount;
    }
  }

  await db.put('accounts', fromAccount);
  await db.put('accounts', toAccount);
  return id;
};

// ---------------------------------------------------------------------------
// Préstamos
// ---------------------------------------------------------------------------

export const getLoans = async () => {
  const db = await getDB();
  return db.getAll('loans');
};

export const addLoan = async (loan) => {
  const db = await getDB();
  return db.add('loans', { ...loan, createdAt: getLocalDateTime() });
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

// Suma una cuota pagada si quedan cuotas pendientes. No mueve saldos.
export const updateLoanPayment = async (id) => {
  const db = await getDB();
  const loan = await db.get('loans', id);
  if (loan && loan.paidInstallments < loan.totalInstallments) {
    loan.paidInstallments += 1;
    await db.put('loans', loan);
  }
  return loan;
};

export const deleteLoan = async (id) => {
  const db = await getDB();
  await db.delete('loans', id);
};

// ---------------------------------------------------------------------------
// Estadísticas
// ---------------------------------------------------------------------------

// Totales de ingresos y gastos del mes (`month` de 1 a 12).
export const getMonthlyStats = async (year, month) => {
  await getDB();
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = `${year}-${String(month).padStart(2, '0')}-31`;
  const transactions = await getTransactions({ startDate, endDate });
  const income = transactions
    .filter((tx) => tx.type === 'income')
    .reduce((sum, tx) => sum + tx.amount, 0);
  const expenses = transactions
    .filter((tx) => tx.type === 'expense')
    .reduce((sum, tx) => sum + tx.amount, 0);
  return { income, expenses, balance: income - expenses, transactionCount: transactions.length };
};

// ---------------------------------------------------------------------------
// Exportar / importar
// ---------------------------------------------------------------------------

export const exportData = async () => {
  const db = await getDB();
  const data = {
    accounts: await db.getAll('accounts'),
    categories: await db.getAll('categories'),
    transactions: await db.getAll('transactions'),
    loans: await db.getAll('loans'),
    incomes: await db.getAll('incomes'),
    settings: await db.getAll('settings'),
    exportDate: getLocalDateTime(),
    version: '1.1.0',
  };
  return JSON.stringify(data, null, 2);
};

// Reemplaza TODOS los datos por los del JSON recibido.
export const importData = async (jsonString) => {
  const db = await getDB();
  const data = JSON.parse(jsonString);
  const storeNames = ['accounts', 'categories', 'transactions', 'loans', 'incomes', 'settings'];

  for (const storeName of storeNames) {
    const tx = db.transaction(storeName, 'readwrite');
    await tx.objectStore(storeName).clear();
    await tx.done;
  }

  for (const account of data.accounts || []) await db.add('accounts', account);
  for (const category of data.categories || []) await db.add('categories', category);
  for (const transaction of data.transactions || []) await db.add('transactions', transaction);
  for (const loan of data.loans || []) await db.add('loans', loan);
  for (const income of data.incomes || []) await db.add('incomes', income);
  for (const setting of data.settings || []) await db.put('settings', setting);
};

// ---------------------------------------------------------------------------
// Ajustes: tema y fondo de pantalla
// ---------------------------------------------------------------------------

export const getTheme = async () => {
  const db = await getDB();
  const theme = await db.get('settings', 'theme');
  return theme?.value || { primary: '#8b5cf6', income: '#00d09c', expense: '#ff6b6b', transfer: '#8b5cf6' };
};

export const saveTheme = async (theme) => {
  const db = await getDB();
  await db.put('settings', { key: 'theme', value: theme });
  return theme;
};

export const getWallpaper = async () => {
  const db = await getDB();
  const wallpaper = await db.get('settings', 'wallpaper');
  return wallpaper?.value || { image: null, brightness: 50 };
};

export const saveWallpaper = async (wallpaper) => {
  const db = await getDB();
  await db.put('settings', { key: 'wallpaper', value: wallpaper });
  return wallpaper;
};

// ---------------------------------------------------------------------------
// Restaurar desde /backup-data.json
// ---------------------------------------------------------------------------

// Borra todos los datos y vuelve a cargar el backup incluido en la app.
export const reloadFromBackup = async () => {
  dbInstance = null;
  const db = await getDB();
  const storeNames = ['accounts', 'categories', 'transactions', 'loans', 'incomes', 'settings'];

  for (const storeName of storeNames) {
    const tx = db.transaction(storeName, 'readwrite');
    await tx.objectStore(storeName).clear();
    await tx.done;
  }

  const response = await fetch('/backup-data.json');
  if (!response.ok) throw new Error('No se encontró el backup');
  const backup = await response.json();

  for (const account of backup.accounts || []) await db.add('accounts', account);
  for (const category of backup.categories || []) await db.add('categories', category);
  for (const transaction of backup.transactions || []) await db.add('transactions', transaction);
  for (const loan of backup.loans || []) await db.add('loans', loan);
  for (const income of backup.incomes || []) await db.add('incomes', income);

  await db.put('settings', { key: 'initialized', value: true });
  return true;
};
