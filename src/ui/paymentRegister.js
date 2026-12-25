// Formulario para dejar hecho un pago del mes: con un gasto, con una
// transferencia o solo marcándolo. Lógica pura; la pantalla es
// `src/components/PaymentRegisterModal.jsx`.
//
// Los campos: `mode` (gasto, transferencia o solo marcar), `amount` (el texto
// del campo, ya con formato), `date`, la cuenta y subdivisión de donde sale la
// plata, la categoría (gasto) y la cuenta y subdivisión de destino
// (transferencia). Los ids van como número o null.

import { accountsInCurrency, amountToInput, currencyOf, parseAmountInput } from '../domain/money';
import { registerDefaults } from '../domain/monthlyPayments';

export const EXPENSE_MODE = 'expense';
export const TRANSFER_MODE = 'transfer';
export const MARK_MODE = 'mark';

const idOrNull = (value) => {
  const id = Number(value);
  return value !== '' && value !== null && value !== undefined && Number.isInteger(id) ? id : null;
};

const subaccountsOf = (accounts, accountId) =>
  accounts.find((account) => account.id === accountId)?.subaccounts || [];

/**
 * Campos con los que se abre el formulario: el monto previsto, la fecha de hoy
 * y lo que se usó la última vez que se registró ese pago. La primera vez no hay
 * cuenta elegida: la elige el usuario. Sin cuentas en la moneda del pago solo
 * queda marcarlo.
 * @param {object} payment
 * @param {object[]} accounts
 * @param {object[]} categories
 * @param {string} today 'YYYY-MM-DD'
 */
export const initialRegisterFields = (payment, accounts, categories, today) => {
  const defaults = registerDefaults(payment, accounts, categories);
  const currency = currencyOf(payment);
  const hasAccounts = accountsInCurrency(accounts, currency).length > 0;
  return {
    mode: hasAccounts ? defaults.type : MARK_MODE,
    amount: payment.amount ? amountToInput(payment.amount, currency) : '',
    date: today,
    accountId: defaults.accountId,
    subaccountId: defaults.subaccountId,
    categoryId: defaults.categoryId,
    toAccountId: defaults.toAccountId === defaults.accountId ? null : defaults.toAccountId,
    toSubaccountId: defaults.toAccountId === defaults.accountId ? null : defaults.toSubaccountId,
  };
};

/** Campos después de elegir de qué cuenta sale la plata: la subdivisión vuelve a "general". */
export const fieldsAfterAccountChange = (fields, value) => {
  const accountId = idOrNull(value);
  const isAlsoDestination = accountId !== null && accountId === fields.toAccountId;
  return {
    ...fields,
    accountId,
    subaccountId: null,
    toAccountId: isAlsoDestination ? null : fields.toAccountId,
    toSubaccountId: isAlsoDestination ? null : fields.toSubaccountId,
  };
};

/** Campos después de elegir la cuenta de destino de la transferencia. */
export const fieldsAfterDestinationChange = (fields, value) => ({
  ...fields,
  toAccountId: idOrNull(value),
  toSubaccountId: null,
});

/** Campos después de elegir una subdivisión, una categoría o la subdivisión de destino. */
export const fieldsAfterIdChange = (fields, name, value) => ({ ...fields, [name]: idOrNull(value) });

/** Cuentas a las que se puede transferir desde la cuenta elegida: las demás de la moneda del pago. */
export const destinationAccounts = (fields, payment, accounts) =>
  accountsInCurrency(accounts, currencyOf(payment)).filter((account) => account.id !== fields.accountId);

/** Monto escrito, en la unidad mínima de la moneda del pago (0 si está vacío). */
export const enteredAmount = (fields, payment) => parseAmountInput(fields.amount, currencyOf(payment)) || 0;

/**
 * Por qué todavía no se puede guardar, como mensaje para el usuario; null si
 * se puede. Solo marcar no pide nada.
 */
export const registerProblem = (fields, payment, accounts) => {
  if (fields.mode === MARK_MODE) return null;
  if (!(enteredAmount(fields, payment) > 0)) return 'Escribe el monto del pago';
  if (!fields.date) return 'Elige la fecha del pago';
  const usable = accountsInCurrency(accounts, currencyOf(payment));
  if (!usable.some((account) => account.id === fields.accountId)) {
    return fields.mode === TRANSFER_MODE ? 'Elige de qué cuenta sale la plata' : 'Elige la cuenta de pago';
  }
  if (fields.mode !== TRANSFER_MODE) return null;
  if (!destinationAccounts(fields, payment, accounts).some((account) => account.id === fields.toAccountId)) {
    return 'Elige la cuenta de destino';
  }
  return null;
};

// La subdivisión solo vale si sigue siendo de la cuenta elegida.
const subaccountIn = (accounts, accountId, subaccountId) =>
  subaccountsOf(accounts, accountId).some((subaccount) => subaccount.id === subaccountId) ? subaccountId : null;

/**
 * Movimiento que registra el pago, tal como lo recibe `registerMonthlyPayment`.
 * Solo tiene sentido si `registerProblem` devolvió null y el modo no es "solo marcar".
 */
export const movementFrom = (fields, payment, accounts) => {
  const base = { amount: enteredAmount(fields, payment), date: fields.date };
  if (fields.mode === TRANSFER_MODE) {
    return {
      ...base,
      type: 'transfer',
      fromAccountId: fields.accountId,
      fromSubaccountId: subaccountIn(accounts, fields.accountId, fields.subaccountId),
      toAccountId: fields.toAccountId,
      toSubaccountId: subaccountIn(accounts, fields.toAccountId, fields.toSubaccountId),
    };
  }
  return {
    ...base,
    type: 'expense',
    accountId: fields.accountId,
    subaccountId: subaccountIn(accounts, fields.accountId, fields.subaccountId),
    categoryId: fields.categoryId,
  };
};
