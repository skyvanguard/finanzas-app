// Búsquedas y agregaciones sobre las listas cargadas en el contexto.

export const getAccountById = (accounts, id) => accounts?.find((account) => account.id === id);

export const getCategoryById = (categories, id) => categories?.find((category) => category.id === id);

export const getAccountName = (accounts, id) => getAccountById(accounts, id)?.name || '';

export const getCategoryName = (categories, id) => getCategoryById(categories, id)?.name || '';

// Suma de los saldos de todas las cuentas.
export const getTotalBalance = (accounts) =>
  accounts?.reduce((total, account) => total + (account.balance || 0), 0) || 0;

// Agrupa transacciones por su campo `date`: { 'YYYY-MM-DD': [tx, ...] }.
export const groupByDate = (transactions) =>
  transactions?.reduce((groups, transaction) => {
    const date = transaction.date;
    if (!groups[date]) groups[date] = [];
    groups[date].push(transaction);
    return groups;
  }, {}) || {};
