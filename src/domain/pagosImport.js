// Lectura del respaldo de la app "Pagos Mensuales" (una lista de pagos con una
// casilla por pago) para traer esa lista a los pagos del mes.
//
// El archivo viene de afuera: se revisa entero acá, en la entrada, y solo salen
// de este módulo textos recortados, montos enteros y colores #rrggbb.
//
// Formato: { payments: [{ name, amount: "1.350.000" | "variable", category,
// order, paid }], settings: [{ key: 'budget' | 'categoryColors', value }], exportedAt }

import { BusinessRuleError } from './errors';
import { DEFAULT_CURRENCY, accountsInCurrency, parseFreeAmount } from './money';
import { isMonth, monthOf } from './loanSchedule';
import { MAX_GROUP_LENGTH, MAX_NAME_LENGTH, nameWords, nextOrder, normalizeName } from './monthlyPayments';
import { safeHexColor } from '../utils/safeColor';

const MAX_PAYMENTS = 300;
// Un monto escrito no pasa de unos pocos caracteres: un texto más largo no lo es.
const MAX_AMOUNT_TEXT = 40;
// El texto entero tiene que ser un monto ("1.350.000", "Gs 1.500,50"). Algo como
// "aprox 3" o "1.500 a 2.000" no lo es, y el pago queda como variable.
const WHOLE_AMOUNT = /^(?:GS\.?\s*)?\d+(?:[.,]\d+)*(?:\s*GS\.?)?$/i;
const isAmountText = (text) => text.length <= MAX_AMOUNT_TEXT && WHOLE_AMOUNT.test(text);
const VARIABLE = 'VARIABLE';
// Palabras que dicen que el pago no es un gasto sino plata que se aparta: se
// registra como transferencia hacia la subdivisión o la cuenta que nombra.
const FUNDING_WORDS = new Set([
  'INYECTAR',
  'INYECCION',
  'TRANSFERIR',
  'TRANSFERENCIA',
  'AHORRAR',
  'AHORRO',
  'GUARDAR',
  'FONDEAR',
]);
const NOT_A_PAGOS_FILE = 'El archivo no es un respaldo de Pagos Mensuales';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const cleanText = (text, maxLength) =>
  (typeof text === 'string' ? text : '').replace(/\s+/g, ' ').trim().slice(0, maxLength);

const amountTextOf = (amount) => (typeof amount === 'string' || typeof amount === 'number' ? String(amount).trim() : '');

// Un pago del archivo, ya limpio. `amount` es null si es variable; `isOddAmount`
// avisa que el texto del monto no era ni un número ni "variable".
const readEntry = (entry, index) => {
  const amountText = amountTextOf(entry.amount);
  const parsed = isAmountText(amountText) ? parseFreeAmount(amountText, DEFAULT_CURRENCY) : null;
  const amount = Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  return {
    name: cleanText(entry.name, MAX_NAME_LENGTH),
    group: cleanText(entry.category, MAX_GROUP_LENGTH),
    amount,
    isOddAmount: amount === null && amountText !== '' && normalizeName(amountText) !== VARIABLE,
    order: Number.isFinite(entry.order) ? entry.order : index,
    isPaid: entry.paid === true,
  };
};

const readEntries = (data) => {
  if (!isRecord(data) || !Array.isArray(data.payments)) throw new BusinessRuleError(NOT_A_PAGOS_FILE);
  if (data.payments.length > MAX_PAYMENTS) {
    throw new BusinessRuleError(`El archivo trae demasiados pagos (más de ${MAX_PAYMENTS})`);
  }
  if (!data.payments.every(isRecord)) throw new BusinessRuleError(NOT_A_PAGOS_FILE);
  return data.payments
    .map(readEntry)
    .filter((entry) => entry.name !== '')
    .sort((a, b) => a.order - b.order);
};

const settingValue = (data, key) =>
  (Array.isArray(data.settings) ? data.settings : []).find((setting) => isRecord(setting) && setting.key === key)
    ?.value;

// Colores por grupo del archivo: solo nombres de grupo válidos con un color #rrggbb.
const readGroupColors = (data) => {
  const colors = settingValue(data, 'categoryColors');
  if (!isRecord(colors)) return {};
  return Object.fromEntries(
    Object.entries(colors)
      .map(([group, color]) => [cleanText(group, MAX_GROUP_LENGTH), safeHexColor(color, null)])
      .filter(([group, color]) => group !== '' && color !== null),
  );
};

const readBudget = (data) => {
  const budget = settingValue(data, 'budget');
  const rounded = typeof budget === 'number' ? Math.round(budget) : NaN;
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : null;
};

const isActiveLoan = (loan) => (Number(loan.paidInstallments) || 0) < (Number(loan.totalInstallments) || 0);

const sameWords = (words, others) => words.length === others.length && words.every((word) => others.includes(word));

// Las palabras del nombre más corto están todas en el más largo.
const sharesWords = (words, others) => {
  const [fewer, more] = words.length <= others.length ? [words, others] : [others, words];
  return fewer.length > 0 && fewer.every((word) => more.includes(word));
};

// Las cuotas de los préstamos ya aparecen solas en la lista. Un pago del archivo
// que se llama como un préstamo activo (o lo nombra, o es nombrado por él) sería
// la misma cuota dos veces. Se compara por palabras enteras: el préstamo "Ana"
// no es el pago "Ventana".
const namesLoan = (name, loans) =>
  loans.filter(isActiveLoan).some((loan) => sharesWords(nameWords(name), nameWords(loan.name)));

// De los candidatos, el único que se llama con las mismas palabras; si no hay
// ninguno así, el único cuyo nombre contiene esas palabras o está contenido en
// ellas ("LUZ" y "Luz y agua"). Null si no hay, o si hay más de uno: ante la
// duda no se recuerda nada.
const matchByName = (words, candidates) => {
  if (words.length === 0) return null;
  const named = candidates.map((candidate) => ({ candidate, words: nameWords(candidate.name) }));
  const same = named.filter((entry) => sameWords(entry.words, words));
  const matches = same.length > 0 ? same : named.filter((entry) => sharesWords(entry.words, words));
  return matches.length === 1 ? matches[0].candidate : null;
};

const NOTHING_REMEMBERED = {
  type: 'expense',
  accountId: null,
  subaccountId: null,
  toAccountId: null,
  toSubaccountId: null,
  categoryId: null,
};

// Con qué se propone registrar el pago la primera vez, según su nombre:
// - si nombra una categoría de gasto o una subdivisión, un gasto con esa
//   categoría, pagado desde esa subdivisión;
// - si además dice que es plata que se aparta ("Inyectar alquiler"), una
//   transferencia hacia esa subdivisión o esa cuenta.
// Es solo lo que aparece elegido en el formulario; ahí se puede cambiar.
const rememberedByName = (name, accounts, categories) => {
  const words = nameWords(name);
  const ownWords = words.filter((word) => !FUNDING_WORDS.has(word));
  const isFunding = ownWords.length < words.length;
  const wanted = ownWords.length > 0 ? ownWords : words;
  const usable = accountsInCurrency(accounts, DEFAULT_CURRENCY);
  const subaccount = matchByName(
    wanted,
    usable.flatMap((account) =>
      (account.subaccounts || []).map((candidate) => ({
        name: candidate.name,
        accountId: account.id,
        subaccountId: candidate.id,
      })),
    ),
  );
  if (isFunding) {
    const account = subaccount ? null : matchByName(wanted, usable);
    if (!subaccount && !account) return null;
    return {
      ...NOTHING_REMEMBERED,
      type: 'transfer',
      toAccountId: subaccount?.accountId ?? account.id,
      toSubaccountId: subaccount?.subaccountId ?? null,
    };
  }
  const category = matchByName(
    wanted,
    (categories || []).filter((candidate) => candidate.type === 'expense'),
  );
  if (!category && !subaccount) return null;
  return {
    ...NOTHING_REMEMBERED,
    accountId: subaccount?.accountId ?? null,
    subaccountId: subaccount?.subaccountId ?? null,
    categoryId: category?.id ?? null,
  };
};

// El pago sigue en la lista: no se quitó, o deja de aparecer más adelante. Uno
// que recién empieza el mes que viene también cuenta.
const isStillListed = (payment, month) => !isMonth(payment.archivedFrom) || month < payment.archivedFrom;

/**
 * Qué pasaría al traer un respaldo de "Pagos Mensuales", sin escribir nada.
 * - `items`: pagos nuevos listos para guardar (sin id ni `createdAt`).
 * - `skippedAsLoans`: nombres que no se copian porque son la cuota de un préstamo.
 * - `skippedAsExisting`: nombres que ya están en la lista (o repetidos en el archivo).
 * - `oddAmounts`: nombres cuyo monto no se entendió y quedan como variables.
 * - `groupColors`: colores de grupo que trae el archivo.
 * - `budget`: "Disponible inicial" del archivo, o null.
 * Los marcados como pagados en el archivo se traen marcados en el mes actual,
 * solo si el archivo se exportó este mes.
 * @param {unknown} data contenido ya parseado del JSON
 * @param {{ today: string, payments: object[], loans: object[], accounts: object[], categories: object[] }} current
 */
export const planPagosImport = (data, { today, payments, loans, accounts, categories }) => {
  const entries = readEntries(data);
  const month = monthOf(today);
  const isFromThisMonth = typeof data.exportedAt === 'string' && data.exportedAt.slice(0, month.length) === month;
  const takenNames = new Set(
    payments.filter((payment) => isStillListed(payment, month)).map((payment) => normalizeName(payment.name)),
  );
  const firstOrder = nextOrder(payments);

  const plan = { items: [], skippedAsLoans: [], skippedAsExisting: [], oddAmounts: [] };
  for (const entry of entries) {
    const name = normalizeName(entry.name);
    if (takenNames.has(name)) {
      plan.skippedAsExisting.push(entry.name);
      continue;
    }
    takenNames.add(name);
    if (namesLoan(name, loans)) {
      plan.skippedAsLoans.push(entry.name);
      continue;
    }
    if (entry.isOddAmount) plan.oddAmounts.push(entry.name);
    plan.items.push({
      name: entry.name,
      group: entry.group,
      amount: entry.amount,
      currency: DEFAULT_CURRENCY,
      order: firstOrder + plan.items.length,
      fromMonth: month,
      marks: entry.isPaid && isFromThisMonth ? [{ month, amount: entry.amount ?? 0 }] : [],
      remembered: rememberedByName(entry.name, accounts, categories),
    });
  }
  return { ...plan, groupColors: readGroupColors(data), budget: readBudget(data) };
};
