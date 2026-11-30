import { describe, it, expect } from 'vitest';
import {
  CURRENCY_CODES,
  accountsInCurrency,
  amountInputMode,
  amountToInput,
  formatListAmount,
  formatMoney,
  sumByCurrency,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
  parseAmountInput,
  totalsByCurrency,
} from './money';

describe('monedas', () => {
  it('hay guaraníes y dólares; lo que no tiene moneda es guaraní', () => {
    expect(CURRENCY_CODES).toEqual(['PYG', 'USD']);
    expect(currencyOf({ currency: 'USD' })).toBe('USD');
    expect(currencyOf({})).toBe('PYG');
    expect(currencyOf({ currency: 'EUR' })).toBe('PYG');
    expect(currencyOf(undefined)).toBe('PYG');
    expect(currencyUnit('PYG')).toBe('Gs');
    expect(currencyUnit('USD')).toBe('US$');
  });
});

describe('formatAmount', () => {
  it('guaraníes sin decimales, igual que antes', () => {
    expect(formatAmount(1500000, 'PYG')).toBe('1.500.000');
    expect(formatAmount(undefined, 'PYG')).toBe('0');
    expect(formatAmount(-25000, 'PYG')).toBe('-25.000');
  });

  it('dólares desde centavos, con dos decimales', () => {
    expect(formatAmount(125050, 'USD')).toBe('1.250,50');
    expect(formatAmount(5, 'USD')).toBe('0,05');
    expect(formatAmount(0, 'USD')).toBe('0,00');
    expect(formatAmount(-1999, 'USD')).toBe('-19,99');
  });
});

describe('input de montos', () => {
  it('guaraníes: solo dígitos, con separador de miles', () => {
    expect(formatAmountInput('1500000', 'PYG')).toBe('1.500.000');
    expect(formatAmountInput('1,5', 'PYG')).toBe('15');
    expect(parseAmountInput('1.500.000', 'PYG')).toBe(1500000);
    expect(parseAmountInput('', 'PYG')).toBe(0);
  });

  it('dólares: coma decimal con hasta dos dígitos, guardado en centavos', () => {
    expect(formatAmountInput('1250', 'USD')).toBe('1.250');
    expect(formatAmountInput('1250,', 'USD')).toBe('1.250,');
    expect(formatAmountInput('1250,509', 'USD')).toBe('1.250,50');
    expect(formatAmountInput(',5', 'USD')).toBe('0,5');
    expect(parseAmountInput('1.250,5', 'USD')).toBe(125050);
    expect(parseAmountInput('1.250', 'USD')).toBe(125000);
    expect(parseAmountInput('0,07', 'USD')).toBe(7);
    expect(parseAmountInput('', 'USD')).toBe(0);
  });

  // La pantalla reformatea el input en cada tecla: así se escribe de verdad.
  const typeInto = (keys, currency) =>
    [...keys].reduce((value, key) => formatAmountInput(value + key, currency), '');

  it('dólares tecleados de a uno: miles, coma o punto decimal y separadores de más', () => {
    expect(typeInto('12505', 'USD')).toBe('12.505');
    expect(typeInto('1250,75', 'USD')).toBe('1.250,75');
    expect(typeInto('1250.75', 'USD')).toBe('1.250,75');
    expect(typeInto('12.', 'USD')).toBe('12,');
    expect(typeInto('1250,75.', 'USD')).toBe('1.250,75');
    expect(typeInto('1250,7,', 'USD')).toBe('1.250,7');
    expect(typeInto('1250,759', 'USD')).toBe('1.250,75');
    expect(parseAmountInput(typeInto('12505', 'USD'), 'USD')).toBe(1250500);
    expect(parseAmountInput(typeInto('1250.75', 'USD'), 'USD')).toBe(125075);
  });

  // Borrar el último carácter de lo que se ve, como la tecla de borrar.
  const backspace = (shown, currency) => formatAmountInput(shown.slice(0, -1), currency);

  it('dólares: borrar un dígito nunca convierte los miles en decimales', () => {
    expect(backspace('1.250', 'USD')).toBe('125');
    expect(backspace('12.505', 'USD')).toBe('1.250');
    expect(backspace('12.345', 'USD')).toBe('1.234');
    expect(backspace('1.250,5', 'USD')).toBe('1.250,');
    expect(backspace('1.250,', 'USD')).toBe('1.250');
    expect(parseAmountInput(backspace('1.250', 'USD'), 'USD')).toBe(12500);
  });

  it('dólares: un punto en el medio es de miles; solo el punto recién tecleado al final es decimal', () => {
    expect(formatAmountInput('1.250', 'USD')).toBe('1.250');
    expect(formatAmountInput('1.250.000', 'USD')).toBe('1.250.000');
    expect(formatAmountInput('1250.', 'USD')).toBe('1.250,');
    expect(parseAmountInput('1.250', 'USD')).toBe(125000);
  });

  it('dólares pegados en formato de Estados Unidos con miles ("1,250.50")', () => {
    expect(formatAmountInput('1,250.50', 'USD')).toBe('1.250,50');
    expect(formatAmountInput('12,345,678.9', 'USD')).toBe('12.345.678,9');
    expect(parseAmountInput('1,250.50', 'USD')).toBe(125050);
  });

  it('guaraníes tecleados de a uno siguen como antes', () => {
    expect(typeInto('1500000', 'PYG')).toBe('1.500.000');
    expect(typeInto('15.0', 'PYG')).toBe('150');
  });

  it('saldos negativos: con allowNegative el signo se conserva al escribir y al leer', () => {
    const negative = { allowNegative: true };
    expect(formatAmountInput('-', 'PYG', negative)).toBe('-');
    expect(formatAmountInput('-1500000', 'PYG', negative)).toBe('-1.500.000');
    expect(formatAmountInput('-1250,5', 'USD', negative)).toBe('-1.250,5');
    expect(parseAmountInput('-1.500.000', 'PYG', negative)).toBe(-1500000);
    expect(parseAmountInput('-1.250,50', 'USD', negative)).toBe(-125050);
    expect(parseAmountInput('-', 'PYG', negative)).toBe(0);
    expect(parseAmountInput(amountToInput(-25000, 'PYG'), 'PYG', negative)).toBe(-25000);
  });

  it('sin allowNegative (montos de movimientos) el signo se descarta como siempre', () => {
    expect(formatAmountInput('-1500', 'PYG')).toBe('1.500');
    expect(parseAmountInput('-1.500', 'PYG')).toBe(1500);
  });

  it('un monto guardado vuelve al input tal como se muestra', () => {
    expect(amountToInput(125050, 'USD')).toBe('1.250,50');
    expect(amountToInput(1500000, 'PYG')).toBe('1.500.000');
    expect(parseAmountInput(amountToInput(125050, 'USD'), 'USD')).toBe(125050);
  });
});

describe('presentación', () => {
  it('con unidad, o en listas sin unidad para guaraníes', () => {
    expect(formatMoney(1500000, 'PYG')).toBe('1.500.000 Gs');
    expect(formatMoney(125050, 'USD')).toBe('1.250,50 US$');
    expect(formatListAmount(1500000, 'PYG')).toBe('1.500.000');
    expect(formatListAmount(125050, 'USD')).toBe('1.250,50 US$');
  });

  it('teclado decimal solo para monedas con centavos', () => {
    expect(amountInputMode('PYG')).toBe('numeric');
    expect(amountInputMode('USD')).toBe('decimal');
  });

  it('filtra cuentas por moneda (las viejas sin moneda son guaraníes)', () => {
    const accounts = [{ id: 1 }, { id: 2, currency: 'USD' }, { id: 3, currency: 'PYG' }];
    expect(accountsInCurrency(accounts, 'PYG').map((account) => account.id)).toEqual([1, 3]);
    expect(accountsInCurrency(accounts, 'USD').map((account) => account.id)).toEqual([2]);
    expect(accountsInCurrency(undefined, 'USD')).toEqual([]);
  });

  it('suma cualquier monto por moneda', () => {
    const loans = [{ monthlyPayment: 100 }, { monthlyPayment: '50', currency: 'USD' }];
    expect(sumByCurrency(loans, (loan) => loan.monthlyPayment)).toEqual({ PYG: 100, USD: 50 });
  });
});

describe('totalsByCurrency', () => {
  it('suma saldos por moneda; guaraníes siempre aparece', () => {
    const accounts = [
      { balance: 1000 },
      { balance: '500', currency: 'PYG' },
      { balance: 2550, currency: 'USD' },
      { balance: 50, currency: 'USD' },
    ];
    expect(totalsByCurrency(accounts)).toEqual({ PYG: 1500, USD: 2600 });
    expect(totalsByCurrency([])).toEqual({ PYG: 0 });
    expect(totalsByCurrency(undefined)).toEqual({ PYG: 0 });
  });
});
