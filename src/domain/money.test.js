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
  parseFreeAmount,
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

  // Pegar `text` en un input que mostraba `shown` (vacío por defecto).
  const pasteInto = (text, currency, shown = '') => formatAmountInput(shown + text, currency, { previous: shown });
  // Teclear de a una tecla avisando, como hacen los formularios, qué mostraba el input.
  const typeKnowingPrevious = (keys, currency) =>
    [...keys].reduce((value, key) => formatAmountInput(value + key, currency, { previous: value }), '');

  it('dólares pegados con punto decimal: "1250.50" son 1.250,50 y no 125.050', () => {
    expect(pasteInto('1250.50', 'USD')).toBe('1.250,50');
    expect(parseAmountInput(pasteInto('1250.50', 'USD'), 'USD')).toBe(125050);
    expect(pasteInto('12.50', 'USD')).toBe('12,50');
    expect(pasteInto('0.99', 'USD')).toBe('0,99');
    expect(pasteInto('.5', 'USD')).toBe('0,50');
    expect(pasteInto('5.5', 'USD')).toBe('5,50');
  });

  it('dólares pegados en los otros formatos usuales', () => {
    expect(pasteInto('1.250,50', 'USD')).toBe('1.250,50');
    expect(pasteInto('1,250.50', 'USD')).toBe('1.250,50');
    expect(pasteInto('1250,5', 'USD')).toBe('1.250,50');
    expect(pasteInto('US$ 1.250,50', 'USD')).toBe('1.250,50');
    expect(pasteInto('1.250.000,75', 'USD')).toBe('1.250.000,75');
    expect(pasteInto('1,250,000.75', 'USD')).toBe('1.250.000,75');
  });

  it('pegado: un separador seguido de tres dígitos es de miles', () => {
    expect(pasteInto('1.500', 'USD')).toBe('1.500,00');
    expect(pasteInto('1,500', 'USD')).toBe('1.500,00');
    expect(pasteInto('1.500.000', 'PYG')).toBe('1.500.000');
  });

  it('pegado: los decimales de más se redondean', () => {
    expect(pasteInto('10.999', 'USD')).toBe('10.999,00');
    expect(pasteInto('10,996.999', 'USD')).toBe('10.997,00');
    expect(pasteInto('0.125', 'USD')).toBe('0,13');
    expect(pasteInto('0,004', 'USD')).toBe('0,00');
    expect(pasteInto('1.005,555', 'USD')).toBe('1.005,56');
  });

  it('guaraníes pegados con decimales: se redondean, no se pegan a los miles', () => {
    expect(pasteInto('1500,50', 'PYG')).toBe('1.501');
    expect(pasteInto('1500.49', 'PYG')).toBe('1.500');
    expect(pasteInto('Gs. 1.500.000', 'PYG')).toBe('1.500.000');
    expect(parseAmountInput(pasteInto('1500,50', 'PYG'), 'PYG')).toBe(1501);
  });

  it('pegado con la unidad delante y un espacio: no pierde los primeros dígitos', () => {
    expect(pasteInto('Gs 1.500.000', 'PYG')).toBe('1.500.000');
    expect(pasteInto('PYG 1.500.000', 'PYG')).toBe('1.500.000');
    expect(pasteInto('Gs 1.500', 'PYG')).toBe('1.500');
    expect(pasteInto('USD 1250.50', 'USD')).toBe('1.250,50');
    expect(pasteInto('US$ 1,250.75', 'USD')).toBe('1.250,75');
    expect(pasteInto('Total: 1.250,50 US$', 'USD')).toBe('1.250,50');
  });

  it('pegar sobre un monto ya escrito lo reemplaza con el valor pegado', () => {
    expect(formatAmountInput('12.50', 'USD', { previous: '1.500' })).toBe('12,50');
    expect(formatAmountInput('1250.75', 'USD', { previous: '8' })).toBe('1.250,75');
  });

  it('reemplazar "12,50" pegando "12.50": con el aviso de pegado no se multiplica por cien', () => {
    expect(formatAmountInput('12.50', 'USD', { previous: '12,50', isPaste: true })).toBe('12,50');
    expect(formatAmountInput('12.5', 'USD', { previous: '12,5', isPaste: true })).toBe('12,50');
  });

  it('reemplazar un monto pegando otro que es su comienzo: "1.25" sobre "1.250,50" es 1,25', () => {
    expect(formatAmountInput('1.25', 'USD', { previous: '1.250,50', isPaste: true })).toBe('1,25');
    expect(formatAmountInput('1.25', 'USD', { previous: '1.250', isPaste: true })).toBe('1,25');
    expect(formatAmountInput('250,50', 'USD', { previous: '1.250,50', isPaste: true })).toBe('250,50');
  });

  it('borrar el final de un monto sigue siendo borrar', () => {
    expect(formatAmountInput('1.25', 'USD', { previous: '1.250' })).toBe('125');
    expect(formatAmountInput('1.250', 'USD', { previous: '1.250,50' })).toBe('1.250');
  });

  it('seleccionar la coma y teclear un punto sigue siendo teclear', () => {
    expect(formatAmountInput('12.50', 'USD', { previous: '12,50' })).toBe('1.250');
  });

  it('con el aviso de pegado, pegar solo dígitos se comporta como teclearlos', () => {
    expect(formatAmountInput('1.2505', 'USD', { previous: '1.250', isPaste: true })).toBe('12.505');
    expect(formatAmountInput('1500000', 'PYG', { previous: '', isPaste: true })).toBe('1.500.000');
  });

  it('pegar solo dígitos se comporta como teclearlos', () => {
    expect(pasteInto('1250', 'USD')).toBe('1.250');
    expect(pasteInto('1500000', 'PYG')).toBe('1.500.000');
    expect(pasteInto('75', 'USD', '1.2')).toBe('1.275');
  });

  it('saldos negativos pegados conservan el signo', () => {
    expect(formatAmountInput('-1250.50', 'USD', { allowNegative: true, previous: '' })).toBe('-1.250,50');
    expect(formatAmountInput('-1250.50', 'USD', { previous: '' })).toBe('1.250,50');
  });

  it('un texto pegado sin números nunca se convierte en un monto', () => {
    expect(pasteInto('hola mundo', 'USD')).toBe('');
    expect(parseAmountInput(pasteInto('hola, mundo', 'USD'), 'USD')).toBe(0);
    expect(parseAmountInput(pasteInto('...', 'USD'), 'USD')).toBe(0);
  });

  it('teclear y borrar de a un carácter da lo mismo con o sin el valor anterior', () => {
    for (const keys of ['12505', '1250,75', '1250.75', '12.', '1250,7,', '1250,759', '0,5']) {
      expect(typeKnowingPrevious(keys, 'USD')).toBe(typeInto(keys, 'USD'));
    }
    expect(typeKnowingPrevious('1500000', 'PYG')).toBe('1.500.000');
    for (const shown of ['1.250', '12.505', '1.250,5', '1.250,']) {
      expect(formatAmountInput(shown.slice(0, -1), 'USD', { previous: shown })).toBe(backspace(shown, 'USD'));
    }
  });

  it('reemplazar todo por una tecla no se toma como pegado', () => {
    expect(formatAmountInput('5', 'USD', { previous: '1.250,50' })).toBe('5');
    expect(formatAmountInput('', 'USD', { previous: '1.250,50' })).toBe('');
  });

  it('parseFreeAmount devuelve la unidad mínima, o null si no hay número', () => {
    expect(parseFreeAmount('1250.50', 'USD')).toBe(125050);
    expect(parseFreeAmount('1.250,50 US$', 'USD')).toBe(125050);
    expect(parseFreeAmount('1500,50')).toBe(1501);
    expect(parseFreeAmount('12.', 'USD')).toBe(1200);
    expect(parseFreeAmount('Gs 1.500.000')).toBe(1500000);
    expect(parseFreeAmount('abc12.5', 'USD')).toBe(1250);
    expect(parseFreeAmount('sin monto', 'USD')).toBeNull();
    expect(parseFreeAmount('', 'USD')).toBeNull();
    expect(parseFreeAmount(undefined, 'USD')).toBeNull();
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
