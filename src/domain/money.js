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

/**
 * Texto del input mientras se escribe. Guaraníes: solo dígitos con separador
 * de miles. Dólares: además una coma decimal con hasta dos dígitos. Con
 * `allowNegative` (saldos de cuentas) se conserva un "-" inicial.
 */
export const formatAmountInput = (text, currency = DEFAULT_CURRENCY, { allowNegative = false } = {}) => {
  if (!text) return '';
  const [sign, raw] = splitSign(text, allowNegative);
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
