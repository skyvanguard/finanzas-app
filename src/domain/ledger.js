// Contabilidad de los movimientos: qué cuenta y qué subcuenta mueve cada uno.
// Funciones puras: no leen ni escriben la base de datos y no mutan sus argumentos.
//
// Glosario:
// - asiento (posting): suma `delta` al saldo de una cuenta y, si tiene
//   `subaccountId`, también al monto asignado (`allocated`) de esa subcuenta.
// - aplicar / revertir: sumar o restar los asientos de un movimiento.

export const APPLY = 1;
export const REVERT = -1;

const toNumber = (value) => Number(value) || 0;

/**
 * Asientos de un movimiento. Un ingreso suma, una transferencia resta en el
 * origen y suma en el destino, y cualquier otro tipo (gasto, cuota) resta.
 * @param {object} transaction
 * @returns {{ accountId: number, subaccountId?: number|null, delta: number }[]}
 */
export const postingsFor = (transaction) => {
  const amount = toNumber(transaction.amount);
  if (transaction.type === 'transfer') {
    return [
      { accountId: transaction.fromAccountId, subaccountId: transaction.fromSubaccountId, delta: -amount },
      { accountId: transaction.toAccountId, subaccountId: transaction.toSubaccountId, delta: amount },
    ];
  }
  const delta = transaction.type === 'income' ? amount : -amount;
  return [{ accountId: transaction.accountId, subaccountId: transaction.subaccountId, delta }];
};

/** Ids de las cuentas que toca un movimiento, sin repetir. */
export const accountIdsOf = (transaction) => [...new Set(postingsFor(transaction).map((posting) => posting.accountId))];

const applyPosting = (account, subaccountId, delta) => {
  const updated = { ...account, balance: toNumber(account.balance) + delta };
  if (subaccountId && account.subaccounts) {
    updated.subaccounts = account.subaccounts.map((sub) =>
      sub.id === subaccountId ? { ...sub, allocated: toNumber(sub.allocated) + delta } : sub,
    );
  }
  return updated;
};

/**
 * Aplica (`APPLY`) o revierte (`REVERT`) un movimiento sobre las cuentas dadas.
 * Las cuentas que no están en el mapa (por ejemplo, ya borradas) se ignoran.
 * Si origen y destino son la misma cuenta, ambos asientos caen sobre ella.
 * @param {Map<number, object>} accountsById
 * @returns {Map<number, object>} mapa nuevo con las cuentas actualizadas
 */
export const applyTransaction = (accountsById, transaction, direction = APPLY) => {
  const result = new Map(accountsById);
  for (const { accountId, subaccountId, delta } of postingsFor(transaction)) {
    const account = result.get(accountId);
    if (account) result.set(accountId, applyPosting(account, subaccountId, delta * direction));
  }
  return result;
};

/**
 * Menor id que puede recibir una cuenta nueva: mayor que el de toda cuenta que
 * todavía usen los movimientos o los préstamos, aunque ya esté borrada. Así una
 * cuenta nueva nunca hereda el historial de otra ni le pisa el nombre guardado.
 * @param {object[]} transactions
 * @param {object[]} loans
 * @returns {number}
 */
export const minNewAccountId = (transactions, loans) => {
  const referenced = [...transactions.flatMap(accountIdsOf), ...loans.map((loan) => loan.accountId)];
  const highest = referenced
    .map(Number)
    .filter(Number.isFinite)
    .reduce((max, id) => Math.max(max, id), 0);
  return highest + 1;
};

/**
 * Próximo id de subcuenta para la cuenta: mayor que cualquier id vivo y que
 * cualquier id que todavía usen los movimientos, para que una subcuenta nueva
 * nunca herede movimientos de una borrada.
 */
export const nextSubaccountId = (account, transactions) => {
  const referenced = transactions
    .flatMap(postingsFor)
    .filter((posting) => posting.accountId === account.id && posting.subaccountId)
    .map((posting) => posting.subaccountId);
  const used = [...(account.subaccounts || []).map((sub) => sub.id), ...referenced]
    .map(Number)
    .filter(Number.isFinite);
  return used.length > 0 ? Math.max(...used) + 1 : 1;
};
