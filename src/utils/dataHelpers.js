// Búsquedas y agregaciones sobre las listas cargadas en el contexto.

export const getAccountById = (accounts, id) => accounts?.find((account) => account.id === id);

export const getCategoryById = (categories, id) => categories?.find((category) => category.id === id);

export const getAccountName = (accounts, id) => getAccountById(accounts, id)?.name || '';

export const getCategoryName = (categories, id) => getCategoryById(categories, id)?.name || '';

// Agrupa transacciones por su campo `date`: { 'YYYY-MM-DD': [tx, ...] }.
export const groupByDate = (transactions) =>
  transactions?.reduce((groups, transaction) => {
    const date = transaction.date;
    if (!groups[date]) groups[date] = [];
    groups[date].push(transaction);
    return groups;
  }, {}) || {};
