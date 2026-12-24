// Formulario "Editar movimiento": qué cuentas y subdivisiones quedan elegidas al
// cambiar el tipo, y qué cambios se guardan. Funciones puras.
//
// Los campos son los valores de los controles (un id, o '' si no hay nada
// elegido). Hay dos grupos de cuentas: `accountId` y `subaccountId` para
// ingresos y gastos, `fromAccountId` y `toAccountId` para transferencias.
//
// `source` dice cuál de los dos grupos manda: el del movimiento guardado o, si
// el usuario eligió algo, el último en el que eligió. Al cambiar de tipo, el
// otro grupo se deduce de ese. Así, pasar por varios tipos sin elegir nada nunca
// cambia las cuentas del movimiento.
//
// `carriedSide` es el lado de la transferencia ('from' o 'to') donde está la
// cuenta del ingreso o gasto; su subdivisión viaja con ella.

const TRANSFER = 'transfer';
const INCOME = 'income';
const FROM = 'from';
const TO = 'to';
const SOURCE = { SINGLE: 'single', TRANSFER: 'transfer' };

const isTransferType = (type) => type === TRANSFER;
const hasValue = (value) => value !== '' && value !== null && value !== undefined;
const isSameId = (a, b) => hasValue(a) && hasValue(b) && Number(a) === Number(b);
const toId = (value) => Number.parseInt(value, 10);
const toIdOrNull = (value) => (hasValue(value) ? Number(value) : null);

// Lado por el que pasa la plata de un ingreso o gasto si se lo convierte en
// transferencia: un ingreso entra (destino); un gasto sale (origen).
const moneySideOf = (type) => (type === INCOME ? TO : FROM);
const oppositeSide = (side) => (side === FROM ? TO : FROM);
const sideAccount = (fields, side) => fields[`${side}AccountId`];

/** Primera cuenta de la lista que no es `accountId`, o '' si no hay otra. */
export const otherAccountId = (accounts, accountId) =>
  accounts.find((account) => !isSameId(account.id, accountId))?.id ?? '';

/**
 * Campos con los que se abre el formulario.
 * @param {object} transaction movimiento que se edita
 * @param {object[]} currencyAccounts cuentas de la moneda del movimiento
 */
export const initialEditFields = (transaction, currencyAccounts) => {
  const firstAccountId = currencyAccounts[0]?.id ?? '';
  const base = {
    type: transaction.type,
    accountId: '',
    subaccountId: '',
    fromAccountId: '',
    toAccountId: '',
    categoryId: '',
    carriedSide: null,
  };
  if (!isTransferType(transaction.type)) {
    return {
      ...base,
      source: SOURCE.SINGLE,
      accountId: transaction.accountId || firstAccountId,
      subaccountId: transaction.subaccountId || '',
      categoryId: transaction.categoryId || '',
    };
  }
  const fromAccountId = transaction.fromAccountId || firstAccountId;
  return {
    ...base,
    source: SOURCE.TRANSFER,
    fromAccountId,
    toAccountId: transaction.toAccountId || otherAccountId(currencyAccounts, fromAccountId),
  };
};

// Subdivisión que el movimiento guardado tiene para esa cuenta en ese lado (los
// ids de subdivisión son de cada cuenta), o null.
const storedSubaccount = (transaction, side, accountId) => {
  if (isTransferType(transaction.type)) {
    return isSameId(transaction[`${side}AccountId`], accountId) ? (transaction[`${side}SubaccountId`] ?? null) : null;
  }
  return isSameId(transaction.accountId, accountId) ? (transaction.subaccountId ?? null) : null;
};

// Transferencia deducida de un ingreso o gasto: su cuenta queda del lado por el
// que pasa la plata; del otro lado va lo que ya estaba elegido, o la primera
// otra cuenta de la moneda (vacío si no hay otra).
const transferFromSingle = (fields, currencyAccounts) => {
  const side = moneySideOf(fields.type);
  const otherSide = oppositeSide(side);
  const chosen = sideAccount(fields, otherSide);
  const isChosenUsable = hasValue(chosen) && !isSameId(chosen, fields.accountId);
  return {
    [`${side}AccountId`]: fields.accountId,
    [`${otherSide}AccountId`]: isChosenUsable ? chosen : otherAccountId(currencyAccounts, fields.accountId),
    carriedSide: side,
  };
};

// Ingreso o gasto deducido de una transferencia: queda la cuenta del lado que
// corresponde (el origen para un gasto, el destino para un ingreso) con la
// subdivisión que tenía guardada. Si ese lado está vacío, no cambia nada.
const singleFromTransfer = (fields, newType, transaction) => {
  const side = moneySideOf(newType);
  const accountId = sideAccount(fields, side);
  if (!hasValue(accountId)) return {};
  if (isSameId(accountId, fields.accountId)) return { carriedSide: side };
  return { accountId, subaccountId: storedSubaccount(transaction, side, accountId) ?? '', carriedSide: side };
};

/**
 * Campos después de elegir un tipo.
 * - El mismo tipo: no cambia nada.
 * - Si manda la cuenta del ingreso o gasto: entre ingreso y gasto se conserva
 *   con su subdivisión, y hacia transferencia pasa al lado que le corresponde
 *   (en vez de proponer la primera cuenta de la lista).
 * - Si mandan las cuentas de la transferencia: quedan como están, y un gasto
 *   toma el origen y un ingreso el destino.
 * La categoría se descarta si es de otro tipo de movimiento; mientras es una
 * transferencia (que no tiene categoría) se guarda por si se vuelve atrás.
 * @param {object} fields
 * @param {string} newType 'expense' | 'income' | 'transfer'
 * @param {{ transaction: object, currencyAccounts: object[], categories: object[] }} context
 */
export const fieldsAfterTypeChange = (fields, newType, { transaction, currencyAccounts, categories }) => {
  if (newType === fields.type) return fields;
  const category = categories.find((item) => isSameId(item.id, fields.categoryId));
  const isCategoryOfAnotherType = !isTransferType(newType) && category && category.type !== newType;
  const changed = { ...fields, type: newType, categoryId: isCategoryOfAnotherType ? '' : fields.categoryId };
  const isSingleSource = fields.source === SOURCE.SINGLE;
  if (isTransferType(newType)) {
    return isSingleSource ? { ...changed, ...transferFromSingle(fields, currencyAccounts) } : changed;
  }
  return isSingleSource ? changed : { ...changed, ...singleFromTransfer(fields, newType, transaction) };
};

/** Campos después de elegir otra cuenta para un ingreso o gasto: la subdivisión se descarta. */
export const fieldsAfterAccountChange = (fields, accountId) => ({
  ...fields,
  accountId,
  subaccountId: '',
  source: SOURCE.SINGLE,
});

/** Campos después de elegir la subdivisión de un ingreso o gasto. */
export const fieldsAfterSubaccountChange = (fields, subaccountId) => ({
  ...fields,
  subaccountId,
  source: SOURCE.SINGLE,
});

/**
 * Campos después de elegir otro origen para una transferencia. Si es la cuenta
 * de destino, el destino pasa a la primera otra cuenta (o queda vacío).
 */
export const fieldsAfterFromAccountChange = (fields, fromAccountId, currencyAccounts) => ({
  ...fields,
  fromAccountId,
  toAccountId: isSameId(fromAccountId, fields.toAccountId)
    ? otherAccountId(currencyAccounts, fromAccountId)
    : fields.toAccountId,
  source: SOURCE.TRANSFER,
});

/** Campos después de elegir otro destino para una transferencia. */
export const fieldsAfterToAccountChange = (fields, toAccountId) => ({
  ...fields,
  toAccountId,
  source: SOURCE.TRANSFER,
});

/**
 * Lo que falta para poder guardar.
 * @returns {string|null} mensaje para el usuario, o null si está completo
 */
export const editProblem = (fields) => {
  if (!isTransferType(fields.type)) return hasValue(fields.accountId) ? null : 'Elige una cuenta';
  if (!hasValue(fields.fromAccountId) || !hasValue(fields.toAccountId)) {
    return 'Se necesitan dos cuentas de la misma moneda para transferir';
  }
  return isSameId(fields.fromAccountId, fields.toAccountId) ? 'Las cuentas deben ser diferentes' : null;
};

// Subdivisión de un lado de la transferencia que se guarda (no se edita en el
// formulario). El lado donde está la cuenta del ingreso o gasto lleva su
// subdivisión; el otro, la que la transferencia guardada tenía de ese lado.
// Siempre que la cuenta de ese lado siga siendo la misma.
const sideSubaccount = (fields, transaction, side, accountId) => {
  if (fields.carriedSide === side && isSameId(accountId, fields.accountId)) return toIdOrNull(fields.subaccountId);
  return isTransferType(transaction.type) ? storedSubaccount(transaction, side, accountId) : null;
};

/**
 * Cambios que se guardan: los campos del tipo elegido y, en null, los del otro.
 * Antes hay que comprobar con `editProblem` que no falte ninguna cuenta.
 * @param {object} fields
 * @param {object} transaction movimiento original
 * @param {{ amount: number, description: string, date: string }} common
 */
export const editUpdates = (fields, transaction, common) => {
  if (isTransferType(fields.type)) {
    const fromAccountId = toId(fields.fromAccountId);
    const toAccountId = toId(fields.toAccountId);
    return {
      ...common,
      type: fields.type,
      categoryId: null,
      subaccountId: null,
      accountId: null,
      fromAccountId,
      toAccountId,
      fromSubaccountId: sideSubaccount(fields, transaction, FROM, fromAccountId),
      toSubaccountId: sideSubaccount(fields, transaction, TO, toAccountId),
    };
  }
  return {
    ...common,
    type: fields.type,
    categoryId: hasValue(fields.categoryId) ? toId(fields.categoryId) : null,
    subaccountId: toIdOrNull(fields.subaccountId),
    accountId: toId(fields.accountId),
    fromAccountId: null,
    toAccountId: null,
    fromSubaccountId: null,
    toSubaccountId: null,
  };
};
