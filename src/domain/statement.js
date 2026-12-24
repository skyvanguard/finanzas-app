// Extracto de movimientos: qué entra en un extracto y cómo se escribe.
// Funciones puras: no tocan el DOM ni la base de datos y no mutan sus argumentos.
// El PDF se arma aparte (src/platform/statementPdf.js) a partir del HTML de acá.
//
// Glosario:
// - período: diario, semanal (de lunes a domingo), mensual, anual o un rango
//   elegido a mano. Siempre termina en un rango { start, end } de fechas
//   locales YYYY-MM-DD, con los dos extremos incluidos.
// - alcance (scope): de qué se pide el extracto: todas las cuentas, una cuenta
//   o una subcuenta. Una transferencia entra si cualquiera de sus dos lados
//   está en el alcance.
// - sentido: una transferencia suma (+1) si entra al alcance, resta (-1) si
//   sale, y es neutra (0) si queda adentro o si el alcance son todas las cuentas.
// - Los montos nunca se convierten ni se suman entre monedas: el resumen trae
//   un bloque por moneda.
import { FROM_SIDE, TO_SIDE, displayAccountName, displaySubaccountName } from './accountNames';
import { CURRENCIES, CURRENCY_CODES, DEFAULT_CURRENCY, currencyOf, formatAmount, formatMoney, sumByCurrency } from './money';

export const PERIOD = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly', CUSTOM: 'custom' };

export const PERIODS = [
  { id: PERIOD.DAILY, label: 'Diario' },
  { id: PERIOD.WEEKLY, label: 'Semanal' },
  { id: PERIOD.MONTHLY, label: 'Mensual' },
  { id: PERIOD.YEARLY, label: 'Anual' },
  { id: PERIOD.CUSTOM, label: 'Personalizado' },
];

export const SCOPE = { ALL: 'all', ACCOUNT: 'account', SUBACCOUNT: 'subaccount' };

const KIND = { INCOME: 'income', EXPENSE: 'expense', TRANSFER: 'transfer' };

/** Nombre de un período ("Mensual"), o '' si no existe. */
export const periodLabel = (periodId) => PERIODS.find((period) => period.id === periodId)?.label ?? '';

// --- Fechas ---

const EMPTY_RANGE = { start: '', end: '' };
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAYS_IN_WEEK = 7;
const MONTHS_IN_YEAR = 12;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const NOON_HOUR = 12;
const DATE_LOCALE = 'es-ES';

const pad = (value, length = 2) => String(value).padStart(length, '0');

const toIsoDate = (date) => `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// Al mediodía local: así ni la zona horaria ni un cambio de hora corren el día.
const parseDay = (isoDate) => new Date(`${isoDate}T12:00:00`);

const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, NOON_HOUR);

// Una fecha YYYY-MM-DD que existe en el calendario ("2026-02-30" no).
const isIsoDate = (value) => typeof value === 'string' && ISO_DATE.test(value) && toIsoDate(parseDay(value)) === value;

const isYear = (year) => Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR;

const weekRange = (weekOf) => {
  if (!isIsoDate(weekOf)) return EMPTY_RANGE;
  const day = parseDay(weekOf);
  // getDay(): domingo 0, lunes 1… El domingo es el séptimo día de su semana.
  const daysSinceMonday = (day.getDay() + DAYS_IN_WEEK - 1) % DAYS_IN_WEEK;
  const monday = addDays(day, -daysSinceMonday);
  return { start: toIsoDate(monday), end: toIsoDate(addDays(monday, DAYS_IN_WEEK - 1)) };
};

const monthRange = (year, month) => {
  if (!isYear(year) || !Number.isInteger(month) || month < 1 || month > MONTHS_IN_YEAR) return EMPTY_RANGE;
  // El día 0 del mes siguiente es el último de este.
  const lastDay = new Date(year, month, 0).getDate();
  return { start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(lastDay)}` };
};

/**
 * Rango de fechas de un período. Cada período lee sus propios datos:
 * diario `{ day }`, semanal `{ weekOf }` (cualquier día de la semana), mensual
 * `{ year, month }` (mes de 1 a 12), anual `{ year }` y personalizado `{ from, to }`.
 * Si faltan o no son válidos devuelve fechas vacías. El personalizado devuelve
 * lo que recibe sin revisarlo: siempre hay que validar el rango con `isValidRange`.
 * @param {string} period id de `PERIODS`
 * @param {{ day?: string, weekOf?: string, year?: number, month?: number, from?: string, to?: string }} [params]
 * @returns {{ start: string, end: string }} fechas YYYY-MM-DD, extremos incluidos
 */
export const periodRange = (period, params = {}) => {
  switch (period) {
    case PERIOD.DAILY:
      return isIsoDate(params.day) ? { start: params.day, end: params.day } : EMPTY_RANGE;
    case PERIOD.WEEKLY:
      return weekRange(params.weekOf);
    case PERIOD.MONTHLY:
      return monthRange(params.year, params.month);
    case PERIOD.YEARLY:
      return isYear(params.year) ? { start: `${params.year}-01-01`, end: `${params.year}-12-31` } : EMPTY_RANGE;
    default:
      return { start: params.from || '', end: params.to || '' };
  }
};

/** Las dos fechas existen y `start` no es posterior a `end`. */
export const isValidRange = (range) => isIsoDate(range?.start) && isIsoDate(range?.end) && range.start <= range.end;

/** "Martes, 1 de diciembre de 2026". */
export const formatLongDate = (isoDate) => {
  const text = parseDay(isoDate).toLocaleDateString(DATE_LOCALE, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Rango en palabras: una fecha si es un solo día; si no, "desde — hasta". */
export const rangeLabel = ({ start, end }) =>
  start === end ? formatLongDate(start) : `${formatLongDate(start)} — ${formatLongDate(end)}`;

/** Momento en que se genera el extracto, en hora local: "22/12/2026 09:05". */
export const generatedAtLabel = (now) =>
  `${now.toLocaleDateString(DATE_LOCALE)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

// --- Alcance ---

// Un lado de un movimiento (cuenta y subcuenta) está dentro del alcance.
// Los ids de subcuenta son propios de cada cuenta: tienen que coincidir los dos.
const isSideInScope = (accountId, subaccountId, scope) => {
  if (scope.type === SCOPE.ACCOUNT) return accountId === scope.accountId;
  if (scope.type === SCOPE.SUBACCOUNT) return accountId === scope.accountId && subaccountId === scope.subaccountId;
  return false;
};

const isWholeScope = (scope) => !scope || (scope.type !== SCOPE.ACCOUNT && scope.type !== SCOPE.SUBACCOUNT);

const isTransfer = (transaction) => transaction.type === KIND.TRANSFER;

/**
 * Movimientos del alcance. Una transferencia entra si sale de él o entra en él.
 * @param {object[]} transactions
 * @param {{ type: string, accountId?: number, subaccountId?: number }} [scope]
 * @returns {object[]}
 */
export const filterByScope = (transactions, scope) => {
  if (isWholeScope(scope)) return transactions;
  return transactions.filter((transaction) =>
    isTransfer(transaction)
      ? isSideInScope(transaction.fromAccountId, transaction.fromSubaccountId, scope) ||
        isSideInScope(transaction.toAccountId, transaction.toSubaccountId, scope)
      : isSideInScope(transaction.accountId, transaction.subaccountId, scope),
  );
};

/**
 * Sentido de una transferencia respecto del alcance.
 * @returns {-1 | 0 | 1} -1 sale, +1 entra, 0 neutra
 */
export const transferDirection = (transaction, scope) => {
  if (isWholeScope(scope)) return 0;
  const leaves = isSideInScope(transaction.fromAccountId, transaction.fromSubaccountId, scope);
  const enters = isSideInScope(transaction.toAccountId, transaction.toSubaccountId, scope);
  if (leaves && !enters) return -1;
  if (enters && !leaves) return 1;
  return 0;
};

// Mismo criterio que los asientos de ledger.js: lo que no es ingreso ni
// transferencia (gasto, cuota) resta.
const kindOf = (transaction) => {
  if (transaction.type === KIND.INCOME) return KIND.INCOME;
  return isTransfer(transaction) ? KIND.TRANSFER : KIND.EXPENSE;
};

const amountOf = (transaction) => Number(transaction.amount) || 0;

// +1 suma al alcance, -1 le resta, 0 no lo cambia.
const signOf = (transaction, scope) => {
  const kind = kindOf(transaction);
  if (kind === KIND.TRANSFER) return transferDirection(transaction, scope);
  return kind === KIND.INCOME ? 1 : -1;
};

/**
 * Cuánto cambia el dinero del alcance con el movimiento, en la unidad mínima
 * de su moneda: positivo si entra, negativo si sale.
 * @returns {number}
 */
// El `|| 0` evita el -0 que da multiplicar -1 por un monto en cero.
export const signedAmount = (transaction, scope) => signOf(transaction, scope) * amountOf(transaction) || 0;

const ALL_ACCOUNTS_LABEL = 'Todas las cuentas';
const UNKNOWN_ACCOUNT_LABEL = 'Cuenta';
const UNKNOWN_SUBACCOUNT_LABEL = 'Subdivisión';
const SUBACCOUNT_SEPARATOR = ' › ';

/** Nombre del alcance para el encabezado y el nombre del archivo. */
export const scopeLabel = (scope, accounts) => {
  if (isWholeScope(scope)) return ALL_ACCOUNTS_LABEL;
  const account = (accounts || []).find((candidate) => candidate.id === scope.accountId);
  const accountName = account?.name || UNKNOWN_ACCOUNT_LABEL;
  if (scope.type === SCOPE.ACCOUNT) return accountName;
  const subaccount = account?.subaccounts?.find((candidate) => candidate.id === scope.subaccountId);
  return `${accountName}${SUBACCOUNT_SEPARATOR}${subaccount?.name || UNKNOWN_SUBACCOUNT_LABEL}`;
};

// --- Filas y totales ---

const DEFAULT_TRANSFER_DESCRIPTION = 'Transferencia';
const NO_DESCRIPTION = 'Sin descripción';
// Cuenta borrada de la que el movimiento no guardó ni el nombre.
const DELETED_ACCOUNT_LABEL = 'Cuenta eliminada';

// "Cuenta › Subcuenta" de un lado del movimiento; si la cuenta se borró, con
// los nombres que el movimiento tiene guardados.
const sideLabel = (transaction, accounts, side) => {
  const accountName = displayAccountName(transaction, accounts, side) || DELETED_ACCOUNT_LABEL;
  const subaccountName = displaySubaccountName(transaction, accounts, side);
  return subaccountName ? `${accountName}${SUBACCOUNT_SEPARATOR}${subaccountName}` : accountName;
};

const rowFor = (transaction, accounts, categories, scope) => {
  const kind = kindOf(transaction);
  const amounts = { kind, sign: signOf(transaction, scope), amount: amountOf(transaction), currency: currencyOf(transaction) };
  if (kind === KIND.TRANSFER) {
    return {
      description: transaction.description || DEFAULT_TRANSFER_DESCRIPTION,
      detail: `${sideLabel(transaction, accounts, FROM_SIDE)} → ${sideLabel(transaction, accounts, TO_SIDE)}`,
      ...amounts,
    };
  }
  const categoryName = (categories || []).find((category) => category.id === transaction.categoryId)?.name || '';
  const accountLabel = sideLabel(transaction, accounts);
  return {
    description: transaction.description || categoryName || NO_DESCRIPTION,
    detail: categoryName ? `${accountLabel} • ${categoryName}` : accountLabel,
    ...amounts,
  };
};

// Hora de carga en milisegundos; 0 si falta o no se puede leer.
const createdTime = (transaction) => {
  const time = new Date(transaction.createdAt || 0).getTime();
  return Number.isNaN(time) ? 0 : time;
};

const byDateThenCreation = (a, b) => {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return createdTime(a) - createdTime(b);
};

// Un bloque por moneda con movimientos, en el orden de CURRENCY_CODES.
// `transfers` es todo lo transferido; `transfersIn` y `transfersOut`, la parte que
// entró y la que salió del alcance (0 con todas las cuentas, donde una
// transferencia no suma ni resta). Así el neto se puede comprobar:
// net = income - expense + transfersIn - transfersOut.
const totalsByCurrency = (transactions, scope) => {
  const sumOf = (valueOf) => sumByCurrency(transactions, valueOf);
  const sumOfKind = (kind) => sumOf((transaction) => (kindOf(transaction) === kind ? amountOf(transaction) : 0));
  const sumOfTransfers = (direction) =>
    sumOf((transaction) =>
      kindOf(transaction) === KIND.TRANSFER && transferDirection(transaction, scope) === direction
        ? amountOf(transaction)
        : 0,
    );
  const counts = sumOf(() => 1);
  const income = sumOfKind(KIND.INCOME);
  const expense = sumOfKind(KIND.EXPENSE);
  const transfers = sumOfKind(KIND.TRANSFER);
  const transfersIn = sumOfTransfers(1);
  const transfersOut = sumOfTransfers(-1);
  const net = sumOf((transaction) => signedAmount(transaction, scope));
  return CURRENCY_CODES.filter((currency) => counts[currency] > 0).map((currency) => ({
    currency,
    count: counts[currency],
    income: income[currency],
    expense: expense[currency],
    transfers: transfers[currency],
    transfersIn: transfersIn[currency],
    transfersOut: transfersOut[currency],
    net: net[currency],
  }));
};

/**
 * Contenido de un extracto: los movimientos del rango y del alcance, ordenados
 * por fecha y hora de carga y agrupados por día, con sus totales por moneda.
 * En cada fila `sign` dice si el monto suma (+1), resta (-1) o no cambia (0)
 * el dinero del alcance; `amount` va siempre sin signo, en la unidad mínima.
 * @param {{
 *   transactions: object[], accounts: object[], categories: object[],
 *   range: { start: string, end: string },
 *   scope: { type: string, accountId?: number, subaccountId?: number },
 * }} input
 * @returns {{
 *   count: number,
 *   days: { date: string, rows: { description: string, detail: string, kind: string, sign: number, amount: number, currency: string }[] }[],
 *   totals: { currency: string, count: number, income: number, expense: number, transfers: number, transfersIn: number, transfersOut: number, net: number }[],
 *   isScoped: boolean,
 * }} `isScoped` es true si el extracto es de una cuenta o subdivisión y no de todas
 */
export const buildStatement = ({ transactions, accounts, categories, range, scope }) => {
  const inRange = (transactions || []).filter(
    (transaction) => transaction.date >= range.start && transaction.date <= range.end,
  );
  const sorted = [...filterByScope(inRange, scope)].sort(byDateThenCreation);
  const dates = [...new Set(sorted.map((transaction) => transaction.date))];
  const days = dates.map((date) => ({
    date,
    rows: sorted
      .filter((transaction) => transaction.date === date)
      .map((transaction) => rowFor(transaction, accounts, categories, scope)),
  }));
  return { count: sorted.length, days, totals: totalsByCurrency(sorted, scope), isScoped: !isWholeScope(scope) };
};

// --- HTML ---

const HTML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Un backup roto puede traer cualquier cosa donde va un texto: solo se
// escriben textos y números; lo demás queda vacío.
const textOf = (value) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

/** Texto seguro para insertar en HTML (contenido o atributo). */
export const escapeHtml = (value) => textOf(value).replace(/[&<>"']/g, (character) => HTML_ENTITIES[character]);

const KIND_COLORS = { [KIND.INCOME]: '#0a9d6b', [KIND.EXPENSE]: '#dc2626', [KIND.TRANSFER]: '#7c3aed' };
const PLUS = '+';
// Signo menos tipográfico (U+2212), del mismo ancho que el "+".
const MINUS = '−';
// La tipografía de la app va primero: está empaquetada, no se baja de internet.
const FONT_FAMILY = "'Inter Variable','Inter',-apple-system,'Segoe UI',Roboto,sans-serif";

const signText = (sign) => {
  if (sign > 0) return PLUS;
  return sign < 0 ? MINUS : '';
};

const currencyName = (currency) => `${CURRENCIES[currency].name} (${CURRENCIES[currency].unit})`;

// Solo con guaraníes el extracto se escribe como siempre: montos sin unidad y
// la moneda aclarada una vez en el encabezado. Con dólares cada monto lleva su unidad.
const isGuaraniOnly = (currencies) => currencies.length === 1 && currencies[0] === DEFAULT_CURRENCY;

const currencyNote = (currencies) => {
  const names = currencies.map(currencyName);
  return names.length > 1 ? `Montos en ${names.join(' y ')}, sin convertir` : `Montos en ${names[0]}`;
};

const rowHtml = (row, formatRowAmount) => `
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding:11px 4px;border-bottom:1px solid #eef0f2;">
          <div style="flex:1;min-width:0;overflow-wrap:break-word;">
            <div style="font-size:15px;color:#111827;font-weight:600;line-height:1.3;">${escapeHtml(row.description)}</div>
            <div style="font-size:12.5px;color:#6b7280;margin-top:2px;line-height:1.3;">${escapeHtml(row.detail)}</div>
          </div>
          <div style="font-size:15px;font-weight:700;color:${KIND_COLORS[row.kind]};white-space:nowrap;">${escapeHtml(signText(row.sign) + formatRowAmount(row.amount, row.currency))}</div>
        </div>`;

/**
 * Atributo del título "(continuación)" que lleva, oculto, cada movimiento que
 * no es el primero de su día. El PDF lo muestra cuando ese movimiento queda
 * primero en una página, para que la página diga de qué día son sus filas.
 */
export const CONTINUATION_ATTRIBUTE = 'data-statement-continuation';

const DAY_TITLE_STYLE =
  'font-size:13.5px;font-weight:700;color:#111827;background:#f3f4f6;padding:7px 12px;border-radius:8px;';

// Bloques de un día: el título con el primer movimiento (para que el título
// nunca quede solo al pie de una página) y después un bloque por movimiento.
const dayBlocks = (day, formatRowAmount) => {
  const dateLabel = escapeHtml(formatLongDate(day.date));
  const [firstRow, ...otherRows] = day.rows.map((row) => rowHtml(row, formatRowAmount));
  const dayHead = `
      <div style="margin-top:18px;">
        <div style="${DAY_TITLE_STYLE}">${dateLabel}</div>
        <div style="margin-top:4px;">${firstRow}</div>
      </div>`;
  const continuationTitle = `
        <div ${CONTINUATION_ATTRIBUTE} style="display:none;margin-bottom:4px;${DAY_TITLE_STYLE}">${dateLabel} (continuación)</div>`;
  return [
    dayHead,
    ...otherRows.map(
      (row) => `
      <div>${continuationTitle}${row}
      </div>`,
    ),
  ];
};

const currencyHeadingHtml = (currency) => `
      <div style="font-size:12px;font-weight:700;color:#6b7280;letter-spacing:0.4px;margin-bottom:8px;">${escapeHtml(currencyName(currency))}</div>`;

const transferTotalHtml = (label, text) =>
  `<div><span style="color:#6b7280;">${label}:</span> <b style="color:${KIND_COLORS[KIND.TRANSFER]};white-space:nowrap;">${text}</b></div>`;

// Transferencias del resumen. Con todas las cuentas es plata que cambió de
// cuenta: no suma ni resta, va sin signo. En el extracto de una cuenta o
// subdivisión se separa lo que entró de lo que salió, para que el saldo neto se
// pueda comprobar con los números que se muestran.
const transferTotalsHtml = (total, amount, isScoped) => {
  if (!isScoped) return transferTotalHtml('Movido entre cuentas', amount(total.transfers));
  const movedInside = total.transfers - total.transfersIn - total.transfersOut;
  return [
    transferTotalHtml('Transferencias recibidas', `${PLUS}${amount(total.transfersIn)}`),
    transferTotalHtml('Transferencias enviadas', `${MINUS}${amount(total.transfersOut)}`),
    ...(movedInside > 0 ? [transferTotalHtml('Movido dentro de la cuenta', amount(movedInside))] : []),
  ].join('\n        ');
};

const totalsHtml = (total, { formatRowAmount, hasHeading, isScoped }) => {
  const netColor = total.net >= 0 ? KIND_COLORS[KIND.INCOME] : KIND_COLORS[KIND.EXPENSE];
  const netText = `${total.net >= 0 ? PLUS : MINUS}${formatMoney(Math.abs(total.net), total.currency)}`;
  const amount = (value) => escapeHtml(formatRowAmount(value, total.currency));
  return `
    <div>${hasHeading ? currencyHeadingHtml(total.currency) : ''}
      <div style="display:flex;flex-wrap:wrap;gap:10px 28px;font-size:13.5px;color:#374151;">
        <div><span style="color:#6b7280;">Movimientos:</span> <b>${total.count}</b></div>
        <div><span style="color:#6b7280;">Ingresos:</span> <b style="color:${KIND_COLORS[KIND.INCOME]};white-space:nowrap;">${PLUS}${amount(total.income)}</b></div>
        <div><span style="color:#6b7280;">Gastos:</span> <b style="color:${KIND_COLORS[KIND.EXPENSE]};white-space:nowrap;">${MINUS}${amount(total.expense)}</b></div>
        ${transferTotalsHtml(total, amount, isScoped)}
      </div>
      <div style="height:1px;background:#e5e7eb;margin:14px 0;"></div>
      <div style="font-size:15px;">
        <span style="color:#6b7280;">Saldo neto del período:</span>
        <b style="color:${netColor};font-size:17px;white-space:nowrap;">${escapeHtml(netText)}</b>
      </div>
    </div>`;
};

const TOTALS_SEPARATOR = '\n    <div style="height:22px;"></div>';

const headerBlock = (meta, currencies) => `
    <div>
      <div style="font-size:26px;font-weight:800;letter-spacing:-0.3px;">Extracto de movimientos</div>
      <div style="margin-top:10px;font-size:13px;color:#6b7280;line-height:1.7;overflow-wrap:break-word;">
        <div><b style="color:#374151;">Período:</b> ${escapeHtml(meta.periodLabel)}</div>
        <div><b style="color:#374151;">Rango:</b> ${escapeHtml(meta.rangeLabel)}</div>
        <div><b style="color:#374151;">Cuenta:</b> ${escapeHtml(meta.scopeLabel)}</div>
        <div><b style="color:#374151;">Generado:</b> ${escapeHtml(meta.generatedAt)} · ${escapeHtml(currencyNote(currencies))}</div>
      </div>
      <div style="height:1px;background:#e5e7eb;margin:18px 0 2px;"></div>
    </div>`;

// Resumen por moneda y pie del extracto.
const closingBlock = (totals, totalsOptions) => `
    <div style="margin-top:28px;">
      <div style="border:1px solid #e5e7eb;border-radius:14px;padding:18px 20px;background:#f9fafb;">
        <div style="font-size:15px;font-weight:700;margin-bottom:12px;">Resumen del período</div>${totals
          .map((total) => totalsHtml(total, totalsOptions))
          .join(TOTALS_SEPARATOR)}
      </div>
      <div style="margin-top:22px;text-align:center;font-size:11px;color:#9ca3af;">Finanzas · Generado localmente en tu dispositivo</div>
    </div>`;

/**
 * @typedef {{
 *   days: ReturnType<typeof buildStatement>['days'],
 *   totals: ReturnType<typeof buildStatement>['totals'],
 *   isScoped?: boolean,
 *   meta: { periodLabel: string, rangeLabel: string, scopeLabel: string, generatedAt: string },
 * }} StatementContent lo que devuelve `buildStatement` más los textos del encabezado
 */

/**
 * Partes del extracto, en orden, cada una en HTML: el encabezado, el título de
 * cada día junto con su primer movimiento, un bloque por cada movimiento
 * restante y el cierre (resumen y pie). Son las unidades que el PDF reparte en
 * páginas: un bloque nunca se parte entre dos.
 * @param {StatementContent} statement
 * @returns {string[]}
 */
export const statementBlocks = ({ days, totals, meta, isScoped = false }) => {
  const currencies = totals.length > 0 ? totals.map((total) => total.currency) : [DEFAULT_CURRENCY];
  const hasUnits = !isGuaraniOnly(currencies);
  const formatRowAmount = hasUnits ? formatMoney : formatAmount;
  return [
    headerBlock(meta, currencies),
    ...days.flatMap((day) => dayBlocks(day, formatRowAmount)),
    closingBlock(totals, { formatRowAmount, hasHeading: hasUnits, isScoped }),
  ];
};

// Estilo de la hoja: márgenes, tipografía y fondo. Los bloques son sus hijos directos.
const SHEET_STYLE = `padding:40px 44px;font-family:${FONT_FAMILY};color:#111827;background:#ffffff;`;

/**
 * HTML del extracto: una hoja (un solo elemento) con los bloques de
 * `statementBlocks` como hijos directos. Lleva los estilos en línea y ningún
 * recurso externo, y todo texto del usuario va escapado.
 * @param {StatementContent} statement
 * @returns {string}
 */
export const statementHtml = (statement) =>
  `<div style="${SHEET_STYLE}">${statementBlocks(statement).join('')}\n  </div>`;

// --- Archivo y resultado ---

const DEFAULT_FILE_SLUG = 'movimientos';
// Marcas de acento que quedan sueltas al descomponer una letra (NFD).
const COMBINING_MARKS = /[\u0300-\u036f]/g;

// Con un nombre de cuenta larguísimo el archivo no se podría guardar (los
// sistemas de archivos aceptan nombres de hasta 255 bytes).
const MAX_SLUG_LENGTH = 80;

const trimDashes = (text) => text.replace(/^-|-$/g, '');

// "Ñandutí › Ahorro" -> "nanduti-ahorro".
const slugify = (text) => {
  const dashed = textOf(text)
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[^a-zA-Z0-9]+/g, '-');
  return trimDashes(trimDashes(dashed).slice(0, MAX_SLUG_LENGTH)).toLowerCase();
};

/** "extracto-banco-ficticio-2026-12-01_a_2026-12-31.pdf". */
export const statementFileName = (label, range) =>
  `extracto-${slugify(label) || DEFAULT_FILE_SLUG}-${range.start}_a_${range.end}.pdf`;

const NO_MOVEMENTS_TEXT = 'No hay movimientos para el período y la cuenta seleccionados.';
// Android no avisa con certeza si se eligió un destino (ver saveFile.js), así
// que el texto no afirma que el archivo se perdió.
const NOT_SAVED_TEXT = 'Si cerraste el menú sin elegir un destino, no se guardó.';
// Resultado de un extracto que el usuario canceló mientras se generaba.
export const STATEMENT_ABORTED = 'aborted';
const ABORTED_TEXT = 'Cancelaste el extracto: no se generó ningún archivo.';

/**
 * Mensaje para mostrar después de pedir un extracto.
 * @param {{ count: number, outcome: 'downloaded' | 'shared' | 'cancelled' | 'aborted' | null }} result
 *   cantidad de movimientos y qué pasó con el archivo (null si no se generó)
 * @returns {{ type: 'ok' | 'error' | 'info', text: string }}
 */
export const statementResult = ({ count, outcome }) => {
  if (count === 0) return { type: 'error', text: NO_MOVEMENTS_TEXT };
  if (outcome === STATEMENT_ABORTED) return { type: 'info', text: ABORTED_TEXT };
  const generated = `Extracto generado: ${count} movimiento${count === 1 ? '' : 's'}.`;
  return { type: 'ok', text: outcome === 'cancelled' ? `${generated} ${NOT_SAVED_TEXT}` : generated };
};
