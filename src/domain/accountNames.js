// Nombres de cuenta y subcuenta guardados en cada movimiento.
//
// Cada movimiento guarda el nombre de las cuentas y subcuentas que usa, para
// que el historial se siga leyendo cuando ya no existen. Mientras existen se
// muestra su nombre actual; el guardado solo se usa cuando se borraron.
// Funciones puras: no leen ni escriben la base de datos y no mutan sus argumentos.
//
// Glosario:
// - lado: cada cuenta que usa un movimiento. Un ingreso o gasto tiene un solo
//   lado (`accountId`); una transferencia tiene dos: origen (`from…`) y destino (`to…`).
//
// Los nombres de los campos son los de los backups de la app: no se pueden cambiar.

/** Ajuste que marca que la carga única de nombres en datos anteriores ya corrió. */
export const NAMES_BACKFILLED_KEY = 'namesBackfilled';

export const ACCOUNT_SIDE = 'account';
export const FROM_SIDE = 'from';
export const TO_SIDE = 'to';

const SIDE_FIELDS = {
  [ACCOUNT_SIDE]: {
    accountId: 'accountId',
    subaccountId: 'subaccountId',
    accountName: 'accountName',
    subaccountName: 'subaccountName',
  },
  [FROM_SIDE]: {
    accountId: 'fromAccountId',
    subaccountId: 'fromSubaccountId',
    accountName: 'fromAccountName',
    subaccountName: 'fromSubaccountName',
  },
  [TO_SIDE]: {
    accountId: 'toAccountId',
    subaccountId: 'toSubaccountId',
    accountName: 'toAccountName',
    subaccountName: 'toSubaccountName',
  },
};
const SINGLE_SIDES = [SIDE_FIELDS[ACCOUNT_SIDE]];
const TRANSFER_SIDES = [SIDE_FIELDS[FROM_SIDE], SIDE_FIELDS[TO_SIDE]];
const NAME_FIELDS = Object.values(SIDE_FIELDS).flatMap((fields) => [fields.accountName, fields.subaccountName]);

const DELETED_ACCOUNT_LABEL = 'Cuenta eliminada';
const DELETED_SUFFIX = '(eliminada)';

const hasName = (name) => typeof name === 'string' && name !== '';

// Lados que usa el movimiento, con el mismo criterio que los asientos de ledger.js.
const sidesOf = (transaction) => (transaction.type === 'transfer' ? TRANSFER_SIDES : SINGLE_SIDES);

const findAccount = (accounts, accountId) => accounts?.find((account) => account.id === accountId);

const findSubaccount = (account, subaccountId) =>
  subaccountId ? account?.subaccounts?.find((sub) => sub.id === subaccountId) : undefined;

// Nombres actuales de un lado, leídos de `account` (la cuenta de ese lado, si
// existe). Lo que ya no existe queda en `undefined`.
const currentNames = (transaction, fields, account) => {
  const subaccount = findSubaccount(account, transaction[fields.subaccountId]);
  return {
    accountName: account ? (account.name ?? '') : undefined,
    subaccountName: subaccount ? (subaccount.name ?? '') : undefined,
  };
};

// Nombre que el movimiento tiene guardado para la cuenta `accountId` ('' si no
// tiene). Se busca por id y no por lado, porque al editar una cuenta puede
// cambiar de lado (origen ↔ destino, o gasto → transferencia).
const storedAccountName = (transaction, accountId) => {
  const fields = sidesOf(transaction).find(
    (side) => transaction[side.accountId] === accountId && hasName(transaction[side.accountName]),
  );
  return fields ? transaction[fields.accountName] : '';
};

// Igual que `storedAccountName`, para una subcuenta. Los ids de subcuenta son
// propios de cada cuenta, así que tienen que coincidir los dos ids.
const storedSubaccountName = (transaction, accountId, subaccountId) => {
  const fields = sidesOf(transaction).find(
    (side) =>
      transaction[side.accountId] === accountId &&
      transaction[side.subaccountId] === subaccountId &&
      hasName(transaction[side.subaccountName]),
  );
  return fields ? transaction[fields.subaccountName] : '';
};

const withoutNames = (transaction) =>
  Object.fromEntries(Object.entries(transaction).filter(([field]) => !NAME_FIELDS.includes(field)));

/**
 * Devuelve el movimiento con sus nombres recalculados, para guardarlo. Cada
 * cuenta o subcuenta que existe aporta su nombre actual; de las que ya no
 * existen se conserva el nombre que `stored` tenía guardado para ese mismo id.
 * Solo quedan los nombres que corresponden al movimiento: los de sus lados y,
 * de subcuenta, solo si el lado tiene subcuenta.
 * @param {object} transaction movimiento a guardar
 * @param {Map<number, object>} accountsById cuentas que existen
 * @param {object} [stored] versión guardada de la que salen los nombres de lo
 *   que ya no existe; al editar, el movimiento anterior
 * @returns {object} movimiento nuevo con los campos de nombre que correspondan
 */
export const withAccountNames = (transaction, accountsById, stored = transaction) => {
  const names = sidesOf(transaction).flatMap((fields) => {
    const accountId = transaction[fields.accountId];
    const subaccountId = transaction[fields.subaccountId];
    const current = currentNames(transaction, fields, accountsById.get(accountId));
    // Sin subcuenta no hay nombre de subcuenta que guardar.
    const subaccountName = subaccountId
      ? (current.subaccountName ?? storedSubaccountName(stored, accountId, subaccountId))
      : '';
    return [
      [fields.accountName, current.accountName ?? storedAccountName(stored, accountId)],
      [fields.subaccountName, subaccountName],
    ];
  });
  return { ...withoutNames(transaction), ...Object.fromEntries(names.filter(([, name]) => hasName(name))) };
};

/**
 * Escribe en el movimiento los nombres actuales de las cuentas de
 * `accountsById` que usa (y de sus subcuentas). No toca nada más: los lados de
 * otras cuentas quedan como estaban. Con `onlyMissing` tampoco pisa los nombres
 * que ya tiene guardados.
 * @param {object} transaction
 * @param {Map<number, object>} accountsById
 * @param {{ onlyMissing?: boolean }} [options]
 * @returns {object} movimiento nuevo, o el mismo objeto si no hay nada que escribir
 */
export const stampAccountNames = (transaction, accountsById, { onlyMissing = false } = {}) => {
  const names = sidesOf(transaction)
    .flatMap((fields) => {
      const current = currentNames(transaction, fields, accountsById.get(transaction[fields.accountId]));
      return [
        [fields.accountName, current.accountName],
        [fields.subaccountName, current.subaccountName],
      ];
    })
    .filter(([field, name]) => {
      if (!hasName(name)) return false;
      return onlyMissing ? !hasName(transaction[field]) : transaction[field] !== name;
    });
  return names.length > 0 ? { ...transaction, ...Object.fromEntries(names) } : transaction;
};

/**
 * Nombre a mostrar de la cuenta de un lado del movimiento: el actual si la
 * cuenta existe; si no, el guardado; si tampoco hay, ''.
 * @param {object} transaction
 * @param {object[]} [accounts] cuentas que existen
 * @param {string} [side] `ACCOUNT_SIDE` (ingresos y gastos), `FROM_SIDE` o `TO_SIDE`
 * @returns {string}
 */
export const displayAccountName = (transaction, accounts, side = ACCOUNT_SIDE) => {
  const fields = SIDE_FIELDS[side];
  const account = findAccount(accounts, transaction[fields.accountId]);
  const stored = transaction[fields.accountName];
  return currentNames(transaction, fields, account).accountName ?? (hasName(stored) ? stored : '');
};

/**
 * Nombre a mostrar de la subcuenta de un lado del movimiento: el actual si la
 * subcuenta existe; si no, el guardado; si tampoco hay (o el lado no tiene
 * subcuenta), ''.
 * @param {object} transaction
 * @param {object[]} [accounts] cuentas que existen
 * @param {string} [side] `ACCOUNT_SIDE` (ingresos y gastos), `FROM_SIDE` o `TO_SIDE`
 * @returns {string}
 */
export const displaySubaccountName = (transaction, accounts, side = ACCOUNT_SIDE) => {
  const fields = SIDE_FIELDS[side];
  if (!transaction[fields.subaccountId]) return '';
  const account = findAccount(accounts, transaction[fields.accountId]);
  const stored = transaction[fields.subaccountName];
  return currentNames(transaction, fields, account).subaccountName ?? (hasName(stored) ? stored : '');
};

/**
 * Texto de la opción que representa a la cuenta `accountId` del movimiento en
 * un selector: su nombre si existe; si se borró, el nombre guardado seguido de
 * "(eliminada)", o "Cuenta eliminada" si no hay nombre guardado.
 * @param {object} transaction
 * @param {object[]} [accounts] cuentas que existen
 * @param {number} accountId
 * @returns {string}
 */
const DELETED_SUBACCOUNT_LABEL = 'Subdivisión eliminada';

/**
 * Texto de la opción que representa, en un selector, a una subdivisión del
 * movimiento que ya no existe: su nombre guardado seguido de "(eliminada)", o
 * "Subdivisión eliminada" si no hay nombre guardado.
 * @param {object} transaction
 * @param {number} accountId cuenta de la subdivisión (los ids son de cada cuenta)
 * @param {number} subaccountId
 * @returns {string}
 */
export const deletedSubaccountLabel = (transaction, accountId, subaccountId) => {
  const side = Object.values(SIDE_FIELDS).find(
    (fields) => transaction[fields.accountId] === accountId && transaction[fields.subaccountId] === subaccountId,
  );
  const stored = side ? transaction[side.subaccountName] : null;
  return hasName(stored) ? `${stored} ${DELETED_SUFFIX}` : DELETED_SUBACCOUNT_LABEL;
};

export const accountOptionLabel = (transaction, accounts, accountId) => {
  const account = findAccount(accounts, accountId);
  if (account) return account.name || DELETED_ACCOUNT_LABEL;
  const stored = storedAccountName(transaction, accountId);
  return stored ? `${stored} ${DELETED_SUFFIX}` : DELETED_ACCOUNT_LABEL;
};
