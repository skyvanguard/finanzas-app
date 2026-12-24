// Dinero en guaraníes y dólares. Funciones puras.
//
// Glosario:
// - moneda: cada cuenta tiene una fija (PYG o USD) y todo lo que la toca
//   (movimientos, subcuentas, préstamos) se expresa en esa moneda.
//   Nunca se convierte entre monedas.
// - unidad mínima: los montos se guardan como enteros en la unidad mínima de
//   su moneda: guaraníes para PYG, centavos para USD. Así 1.250,50 US$ se
//   guarda como 125050 y las sumas no tienen errores de redondeo.
// - Los datos sin `currency` (todo lo anterior a los dólares) son guaraníes.

export const CURRENCIES = {
  PYG: { code: 'PYG', unit: 'Gs', name: 'Guaraníes', decimals: 0 },
  USD: { code: 'USD', unit: 'US$', name: 'Dólares', decimals: 2 },
};
export const CURRENCY_CODES = Object.keys(CURRENCIES);
export const DEFAULT_CURRENCY = 'PYG';

const LOCALE = 'es-PY';
const DECIMAL_SEPARATOR = ',';

export const isCurrency = (code) => Object.hasOwn(CURRENCIES, code);

/** Moneda de una cuenta, movimiento o préstamo (PYG si no tiene una válida). */
export const currencyOf = (record) => (isCurrency(record?.currency) ? record.currency : DEFAULT_CURRENCY);

const decimalsOf = (currency) => CURRENCIES[isCurrency(currency) ? currency : DEFAULT_CURRENCY].decimals;

/** Unidad que se muestra junto al monto: "Gs" o "US$". */
export const currencyUnit = (currency) => CURRENCIES[isCurrency(currency) ? currency : DEFAULT_CURRENCY].unit;

/**
 * Monto guardado (unidad mínima) como texto con separadores de es-PY.
 * 1500000 PYG -> "1.500.000"; 125050 USD -> "1.250,50".
 */
export const formatAmount = (minorUnits, currency = DEFAULT_CURRENCY) => {
  const decimals = decimalsOf(currency);
  const value = (Number(minorUnits) || 0) / 10 ** decimals;
  if (decimals === 0) return new Intl.NumberFormat(LOCALE).format(value);
  return new Intl.NumberFormat(LOCALE, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
};

/** Monto con su unidad: "1.500.000 Gs", "1.250,50 US$". */
export const formatMoney = (minorUnits, currency = DEFAULT_CURRENCY) =>
  `${formatAmount(minorUnits, currency)} ${currencyUnit(currency)}`;

/**
 * Monto para listas y totales: en guaraníes sin unidad, como siempre mostró la
 * app; en otra moneda con su unidad, para no confundirlas ("1.250,50 US$").
 */
export const formatListAmount = (minorUnits, currency = DEFAULT_CURRENCY) =>
  currency === DEFAULT_CURRENCY ? formatAmount(minorUnits, currency) : formatMoney(minorUnits, currency);

/** Teclado del input de montos: con decimales hace falta poder escribir la coma. */
export const amountInputMode = (currency) => (decimalsOf(currency) > 0 ? 'decimal' : 'numeric');

/** Cuentas de una moneda: solo entre ellas puede moverse plata. */
export const accountsInCurrency = (accounts, currency) =>
  (accounts || []).filter((account) => currencyOf(account) === currency);

const groupDigits = (digits) => (digits ? parseInt(digits, 10).toLocaleString(LOCALE) : '');
const onlyDigits = (text) => text.replace(/\D/g, '');

// "1,250.50": formato de Estados Unidos con miles. Tecleando nunca se llega a
// esto (después de la coma decimal no quedan tres dígitos), así que es un pegado.
const US_GROUPED_NUMBER = /^\d{1,3}(,\d{3})+\.\d*$/;

/**
 * Separa parte entera y decimal. El input se reformatea en cada tecla, así que
 * lo que llega es el texto formateado más (o menos) un carácter:
 * - si hay coma, la primera coma es la decimal y los puntos son de miles
 *   (separadores tecleados de más después de la coma se ignoran);
 * - un punto solo es decimal si es lo último que se tecleó ("12." en teclados
 *   de celular que ofrecen punto). En cualquier otro lugar es de miles: así
 *   "1.250" + "5" ("1.2505") y "1.250" con un dígito borrado ("1.25") siguen
 *   siendo miles y nunca se convierten en centavos.
 * @returns {[string, string|null]} [entera, decimal o null si no hay]
 */
const splitDecimal = (raw) => {
  if (US_GROUPED_NUMBER.test(raw)) {
    const dot = raw.lastIndexOf('.');
    return [raw.slice(0, dot), raw.slice(dot + 1)];
  }
  const comma = raw.indexOf(DECIMAL_SEPARATOR);
  if (comma !== -1) return [raw.slice(0, comma), raw.slice(comma + 1)];
  if (raw.endsWith('.')) return [raw.slice(0, -1), ''];
  return [raw, null];
};

const MINUS = '-';

// Separa el signo. Solo cuenta si se permiten negativos (saldos de cuentas) y
// el texto empieza con "-"; en montos de movimientos el "-" se descarta.
const splitSign = (text, allowNegative) => {
  const raw = String(text).trim();
  return allowNegative && raw.startsWith(MINUS) ? [MINUS, raw.slice(1)] : ['', raw];
};

const formatUnsignedInput = (raw, currency) => {
  const decimals = decimalsOf(currency);
  if (decimals === 0) return groupDigits(onlyDigits(raw));

  const [integerPart, fractionPart] = splitDecimal(raw);
  const integerText = groupDigits(onlyDigits(integerPart));
  if (fractionPart === null) return integerText;
  const fraction = onlyDigits(fractionPart).slice(0, decimals);
  return `${integerText || '0'}${DECIMAL_SEPARATOR}${fraction}`;
};

const parseUnsignedInput = (raw, currency) => {
  const decimals = decimalsOf(currency);
  if (decimals === 0) return parseInt(onlyDigits(raw), 10) || 0;

  const [integerPart, fractionPart] = splitDecimal(raw);
  const integerValue = parseInt(onlyDigits(integerPart), 10) || 0;
  const fraction = onlyDigits(fractionPart ?? '').slice(0, decimals).padEnd(decimals, '0');
  return integerValue * 10 ** decimals + (parseInt(fraction, 10) || 0);
};

// --- Montos pegados ---

// El número dentro de un texto pegado, ya sin espacios: "US$1.250,50" ->
// "1.250,50", "Gs.1.500.000" y "Gs1.500.000" -> "1.500.000", ".5" -> ".5".
// Puede empezar con un separador (".5"), salvo que venga pegado a una letra o a
// un dígito: el punto de "Gs." es de la abreviatura, no del número.
const NUMBER_IN_TEXT = /(?:(?<![A-Za-z\d])[.,])?\d[\d.,]*/;
// Un separador solo es decimal si lo siguen uno o dos dígitos; seguido de tres
// ("1.500") es de miles, como lo muestra la app.
const MAX_PASTED_DECIMALS = 2;
const ROUND_UP_FROM = 5;

// Posición del separador decimal de un número escrito de corrido, o -1 si no
// tiene. Con punto y coma, es el que aparece último. Con uno solo, tiene que
// aparecer una sola vez y con uno o dos dígitos detrás, o sin nada más que
// ceros delante ("0.125" no puede ser un separador de miles).
const decimalSeparatorIndex = (number) => {
  const index = Math.max(number.lastIndexOf('.'), number.lastIndexOf(','));
  if (index === -1 || number.indexOf(number[index]) !== index) return -1;
  const hasBothSeparators = number.includes('.') && number.includes(',');
  const hasOnlyZerosBefore = /^0*$/.test(number.slice(0, index));
  const digitsAfter = number.length - index - 1;
  const hasFewDigitsAfter = digitsAfter >= 1 && digitsAfter <= MAX_PASTED_DECIMALS;
  return hasBothSeparators || hasOnlyZerosBefore || hasFewDigitsAfter ? index : -1;
};

/**
 * Monto escrito de corrido (pegado) en cualquier formato usual -> entero en
 * unidad mínima. "1250.50", "1.250,50", "1,250.50" y "US$ 1250,5" son 125050
 * centavos. Los decimales de más se redondean; en guaraníes, todos.
 * @param {string} text
 * @param {string} [currency]
 * @returns {number|null} null si el texto no tiene ningún número
 */
export const parseFreeAmount = (text, currency = DEFAULT_CURRENCY) => {
  const number = NUMBER_IN_TEXT.exec(String(text ?? '').replace(/\s/g, ''))?.[0].replace(/[.,]+$/, '');
  if (!number) return null;
  const decimals = decimalsOf(currency);
  const separator = decimalSeparatorIndex(number);
  const integerDigits = onlyDigits(separator === -1 ? number : number.slice(0, separator));
  const fractionDigits = separator === -1 ? '' : onlyDigits(number.slice(separator + 1));
  const kept = fractionDigits.slice(0, decimals).padEnd(decimals, '0');
  const roundsUp = Number(fractionDigits[decimals] ?? 0) >= ROUND_UP_FROM;
  return (parseInt(integerDigits + kept, 10) || 0) + (roundsUp ? 1 : 0);
};

// Lo que se agregó al pasar de `previous` a `next`: lo que queda de `next` al
// quitarle el principio y el final que comparte con `previous`.
const insertedText = (previous, next) => {
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) start += 1;
  let end = 0;
  const longestEnd = Math.min(previous.length, next.length) - start;
  while (end < longestEnd && previous[previous.length - 1 - end] === next[next.length - 1 - end]) end += 1;
  return next.slice(start, next.length - end);
};

// Un monto pegado trae sus propios separadores. Se lo reconoce porque el
// navegador avisa que fue un pegado (`isPaste`) o, si no avisa (algunos teclados
// de teléfono pegan como si teclearan), porque de golpe entra más de un
// carácter: tecleando se agrega uno por vez.
// Si lo pegado es un trozo de lo que ya estaba ("1.25" sobre "1.250,50") no
// queda nada insertado para mirar: con el aviso del navegador, decide el texto entero.
const isPastedAmount = (previous, next, isPaste) => {
  const inserted = insertedText(previous, next);
  if (isPaste && inserted === '') return /[.,]/.test(next);
  return /[.,]/.test(inserted) && (isPaste || inserted.length > 1);
};

/**
 * Texto del input mientras se escribe. Guaraníes: solo dígitos con separador
 * de miles. Dólares: además una coma decimal con hasta dos dígitos. Con
 * `allowNegative` (saldos de cuentas) se conserva un "-" inicial.
 *
 * `previous` es lo que el input mostraba antes del cambio. Con él se reconoce
 * un monto pegado ("1250.50"), que se lee con sus propios separadores en vez de
 * tomar el punto como separador de miles. `isPaste` es true cuando el navegador
 * avisó que el cambio fue un pegado (`isPasteEvent`).
 * @param {string} text lo que quedó en el input
 * @param {string} [currency]
 * @param {{ allowNegative?: boolean, previous?: string, isPaste?: boolean }} [options]
 * @returns {string}
 */
export const formatAmountInput = (
  text,
  currency = DEFAULT_CURRENCY,
  { allowNegative = false, previous, isPaste = false } = {},
) => {
  if (!text) return '';
  const [sign, raw] = splitSign(text, allowNegative);
  if (typeof previous === 'string' && isPastedAmount(previous, String(text), isPaste)) {
    const pasted = parseFreeAmount(raw, currency);
    if (pasted !== null) return sign + formatAmount(pasted, currency);
  }
  return sign + formatUnsignedInput(raw, currency);
};

/** Texto del input -> entero en unidad mínima (0 si está vacío). */
export const parseAmountInput = (text, currency = DEFAULT_CURRENCY, { allowNegative = false } = {}) => {
  if (!text) return 0;
  const [sign, raw] = splitSign(text, allowNegative);
  const value = parseUnsignedInput(raw, currency);
  return sign && value ? -value : value;
};

/** Monto guardado -> texto para precargar un input al editar. */
export const amountToInput = (minorUnits, currency = DEFAULT_CURRENCY) => formatAmount(minorUnits, currency);

/**
 * Suma `amountOf(registro)` separada por la moneda de cada registro; nunca
 * mezcla monedas. PYG siempre aparece; las demás solo si hay registros.
 * @returns {Record<string, number>}
 */
export const sumByCurrency = (records, amountOf) =>
  (records || []).reduce(
    (totals, record) => {
      const currency = currencyOf(record);
      return { ...totals, [currency]: (totals[currency] || 0) + (Number(amountOf(record)) || 0) };
    },
    { [DEFAULT_CURRENCY]: 0 },
  );

/** Suma de saldos de cuentas por moneda. */
export const totalsByCurrency = (accounts) => sumByCurrency(accounts, (account) => account.balance);
