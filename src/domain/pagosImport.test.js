import { describe, it, expect } from 'vitest';
import { planPagosImport } from './pagosImport';

const TODAY = '2026-12-24';
const MONTH = '2026-12';

// Respaldo sintético con la forma del que exporta "Pagos Mensuales".
const backup = (payments, extra = {}) => ({
  payments,
  settings: [],
  exportedAt: '2026-12-24T15:00:00.000Z',
  ...extra,
});

const entry = (name, fields = {}) => ({ id: 1, name, amount: '50.000', category: 'Servicios', order: 1, paid: false, ...fields });

const current = (fields = {}) => ({ today: TODAY, payments: [], loans: [], accounts: [], categories: [], ...fields });

const plan = (payments, currentFields, extra) => planPagosImport(backup(payments, extra), current(currentFields));

describe('traer la lista de Pagos Mensuales', () => {
  it('convierte cada pago: nombre, grupo, monto entero, guaraníes y orden después de los que hay', () => {
    const existing = [{ id: 9, name: 'OTRO', order: 4, fromMonth: '2026-01' }];
    const result = plan([entry('ALQUILER', { amount: '1.350.000', category: 'Techo' })], { payments: existing });
    expect(result.items).toEqual([
      {
        name: 'ALQUILER',
        group: 'Techo',
        amount: 1350000,
        currency: 'PYG',
        order: 5,
        fromMonth: MONTH,
        marks: [],
        remembered: null,
      },
    ]);
  });

  it('respeta el orden del archivo, no el de la lista', () => {
    const result = plan([entry('C', { order: 3 }), entry('A', { order: 1 }), entry('B', { order: 2 })]);
    expect(result.items.map((item) => [item.name, item.order])).toEqual([['A', 1], ['B', 2], ['C', 3]]);
  });

  it('"variable" y un monto vacío quedan como variables, sin aviso', () => {
    const result = plan([entry('LUZ', { amount: 'variable' }), entry('GAS', { amount: '' }), entry('AGUA', { amount: ' Variable ' })]);
    expect(result.items.map((item) => item.amount)).toEqual([null, null, null]);
    expect(result.oddAmounts).toEqual([]);
  });

  it('un monto que no se entiende queda como variable y se avisa', () => {
    const result = plan([entry('SEGURO', { amount: 'consultar' }), entry('CLUB', { amount: { x: 1 } })]);
    expect(result.items.map((item) => item.amount)).toEqual([null, null]);
    expect(result.oddAmounts).toEqual(['SEGURO']);
  });

  it('un texto que no es entero un monto no se toma por uno', () => {
    const odd = ['-5.000', '2,5 millones', '1.500 a 2.000', 'aprox 3', '1..5', '9'.repeat(30), `1${'.'.repeat(5000)}1`];
    const result = plan(odd.map((amount, index) => entry(`P${index}`, { amount, order: index })));
    expect(result.items.map((item) => item.amount)).toEqual(odd.map(() => null));
    expect(result.oddAmounts).toHaveLength(odd.length);
  });

  it('lee montos con texto alrededor y montos numéricos', () => {
    const result = plan([entry('A', { amount: 'Gs 135.000' }), entry('B', { amount: 58240 })]);
    expect(result.items.map((item) => item.amount)).toEqual([135000, 58240]);
  });

  it('los pagados se traen marcados en el mes actual, por su monto', () => {
    const result = plan([entry('AGUA', { amount: '61.300', paid: true }), entry('LUZ', { amount: 'variable', paid: true })]);
    expect(result.items[0].marks).toEqual([{ month: MONTH, amount: 61300 }]);
    expect(result.items[1].marks).toEqual([{ month: MONTH, amount: 0 }]);
  });

  it('si el archivo es de otro mes, nada se trae marcado', () => {
    const old = { exportedAt: '2026-11-30T23:00:00.000Z' };
    expect(plan([entry('AGUA', { paid: true })], {}, old).items[0].marks).toEqual([]);
    expect(plan([entry('AGUA', { paid: true })], {}, { exportedAt: undefined }).items[0].marks).toEqual([]);
  });

  it('no copia un pago que ya está en la lista ni uno repetido en el archivo', () => {
    const existing = [{ id: 1, name: 'Jardín de infantes', order: 1, fromMonth: '2026-01' }];
    const result = plan([entry('JARDIN DE INFANTES'), entry('WIFI'), entry('wifi')], { payments: existing });
    expect(result.items.map((item) => item.name)).toEqual(['WIFI']);
    expect(result.skippedAsExisting).toEqual(['JARDIN DE INFANTES', 'wifi']);
  });

  it('un pago que recién aparece desde un mes futuro también cuenta como ya traído', () => {
    const upcoming = [{ id: 1, name: 'WIFI', order: 1, fromMonth: '2027-02' }];
    const result = plan([entry('WIFI')], { payments: upcoming });
    expect(result.items).toEqual([]);
    expect(result.skippedAsExisting).toEqual(['WIFI']);
  });

  it('un pago quitado de la lista se puede volver a traer', () => {
    const archived = [{ id: 1, name: 'WIFI', order: 1, fromMonth: '2026-01', archivedFrom: '2026-12' }];
    expect(plan([entry('WIFI')], { payments: archived }).items).toHaveLength(1);
  });

  it('no copia la cuota de un préstamo activo: ya aparece sola', () => {
    const loans = [
      { id: 1, name: 'Préstamo Auto', totalInstallments: 12, paidInstallments: 4 },
      { id: 2, name: 'Moto', totalInstallments: 6, paidInstallments: 2 },
    ];
    const result = plan([entry('PRESTAMO AUTO'), entry('CUOTA MOTO'), entry('WIFI')], { loans });
    expect(result.skippedAsLoans).toEqual(['PRESTAMO AUTO', 'CUOTA MOTO']);
    expect(result.items.map((item) => item.name)).toEqual(['WIFI']);
  });

  it('el préstamo se reconoce por palabras enteras, no por un pedazo de otra', () => {
    const loans = [{ id: 1, name: 'Ana', totalInstallments: 6, paidInstallments: 1 }];
    const result = plan([entry('VENTANA NUEVA'), entry('CUOTA ANA')], { loans });
    expect(result.skippedAsLoans).toEqual(['CUOTA ANA']);
    expect(result.items.map((item) => item.name)).toEqual(['VENTANA NUEVA']);
  });

  it('un préstamo terminado no impide traer el pago', () => {
    const loans = [{ id: 1, name: 'Moto', totalInstallments: 6, paidInstallments: 6 }];
    expect(plan([entry('MOTO')], { loans }).items).toHaveLength(1);
  });

  it('nombres de préstamo muy cortos no descartan pagos por casualidad', () => {
    const loans = [{ id: 1, name: 'AB', totalInstallments: 6, paidInstallments: 1 }];
    expect(plan([entry('TRABAJO')], { loans }).items).toHaveLength(1);
  });

  it('recuerda la categoría de gasto y la subdivisión que se llaman igual', () => {
    const accounts = [{ id: 3, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 2, name: 'Alquiler' }] }];
    const categories = [{ id: 8, name: 'alquiler', type: 'expense' }, { id: 9, name: 'Alquiler', type: 'income' }];
    expect(plan([entry('ALQUILER')], { accounts, categories }).items[0].remembered).toEqual({
      type: 'expense',
      accountId: 3,
      subaccountId: 2,
      categoryId: 8,
      toAccountId: null,
      toSubaccountId: null,
    });
  });

  it('compara por palabras: los signos, los emojis y las palabras cortas no cuentan', () => {
    const accounts = [{ id: 3, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 2, name: 'Luz (casa)' }] }];
    const categories = [{ id: 8, name: '💡 Luz de la casa', type: 'expense' }];
    expect(plan([entry('LUZ CASA')], { accounts, categories }).items[0].remembered).toMatchObject({
      type: 'expense',
      accountId: 3,
      subaccountId: 2,
      categoryId: 8,
    });
  });

  it('si ninguno se llama igual, vale el único que lo nombra o es nombrado por él', () => {
    const categories = [{ id: 8, name: 'Luz y agua', type: 'expense' }, { id: 9, name: 'Internet', type: 'expense' }];
    const remembered = (name) => plan([entry(name)], { categories }).items[0].remembered;
    expect(remembered('LUZ')).toMatchObject({ categoryId: 8 });
    expect(remembered('INTERNET HOGAR')).toMatchObject({ categoryId: 9 });
    expect(remembered('TELEFONO')).toBeNull();
  });

  it('el que se llama igual gana sobre los que solo lo nombran', () => {
    const categories = [{ id: 8, name: 'Luz y agua', type: 'expense' }, { id: 9, name: 'Luz', type: 'expense' }];
    expect(plan([entry('LUZ')], { categories }).items[0].remembered).toMatchObject({ categoryId: 9 });
  });

  it('si más de uno lo nombra, no adivina', () => {
    const categories = [{ id: 8, name: 'Luz y agua', type: 'expense' }, { id: 9, name: 'Luz del local', type: 'expense' }];
    expect(plan([entry('LUZ')], { categories }).items[0].remembered).toBeNull();
  });

  it('un pago que aparta plata se propone como transferencia hacia la subdivisión que nombra', () => {
    const accounts = [{ id: 3, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 2, name: 'Alquiler' }] }];
    const categories = [{ id: 8, name: 'Alquiler', type: 'expense' }];
    expect(plan([entry('INYECTAR ALQUILER')], { accounts, categories }).items[0].remembered).toEqual({
      type: 'transfer',
      accountId: null,
      subaccountId: null,
      toAccountId: 3,
      toSubaccountId: 2,
      categoryId: null,
    });
  });

  it('o hacia la cuenta que nombra, si no es una subdivisión', () => {
    const accounts = [
      { id: 3, name: 'Caja de ahorro', currency: 'PYG' },
      { id: 4, name: 'Viajes', currency: 'PYG' },
      { id: 5, name: 'Viajes', currency: 'USD' },
    ];
    const remembered = (name) => plan([entry(name)], { accounts }).items[0].remembered;
    expect(remembered('AHORRO VIAJES')).toMatchObject({ type: 'transfer', toAccountId: 4, toSubaccountId: null });
    expect(remembered('AHORRO')).toMatchObject({ type: 'transfer', toAccountId: 3 });
    expect(remembered('INYECTAR OTRA COSA')).toBeNull();
  });

  it('una cuenta que se llama como el pago no queda como la cuenta de la que sale un gasto', () => {
    const accounts = [{ id: 3, name: 'Wifi', currency: 'PYG' }];
    expect(plan([entry('WIFI')], { accounts }).items[0].remembered).toBeNull();
  });

  it('si hay dos con el mismo nombre no adivina', () => {
    const accounts = [
      { id: 1, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 1, name: 'Luz' }] },
      { id: 2, name: 'Caja', currency: 'PYG', subaccounts: [{ id: 1, name: 'Luz' }] },
    ];
    const categories = [{ id: 1, name: 'Luz', type: 'expense' }, { id: 2, name: 'LUZ', type: 'expense' }];
    expect(plan([entry('LUZ')], { accounts, categories }).items[0].remembered).toBeNull();
  });

  it('trae los colores de grupo válidos y descarta lo que no es un color', () => {
    const settings = [
      { key: 'categoryColors', value: { Servicios: '#1d4ed8', Malo: 'url(http://x)', '  ': '#000000', Otro: 5 } },
    ];
    expect(plan([entry('WIFI')], {}, { settings }).groupColors).toEqual({ Servicios: '#1d4ed8' });
    expect(plan([entry('WIFI')]).groupColors).toEqual({});
  });

  it('trae el disponible inicial solo si es un número positivo', () => {
    const withBudget = (value) => plan([entry('WIFI')], {}, { settings: [{ key: 'budget', value }] }).budget;
    expect(withBudget(20000000)).toBe(20000000);
    expect(withBudget('20000000')).toBeNull();
    expect(withBudget(-5)).toBeNull();
    expect(withBudget(1e300)).toBeNull();
    expect(withBudget(1500000.4)).toBe(1500000);
    expect(plan([entry('WIFI')]).budget).toBeNull();
  });

  it('recorta nombres y grupos demasiado largos y saltea los que no tienen nombre', () => {
    const result = plan([entry('x'.repeat(500), { category: 'y'.repeat(500) }), entry('   '), entry(42)]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].name).toHaveLength(60);
    expect(result.items[0].group).toHaveLength(30);
  });

  it('un archivo sin pagos no trae nada', () => {
    expect(plan([]).items).toEqual([]);
  });

  it('rechaza lo que no es un respaldo de Pagos Mensuales', () => {
    const message = 'El archivo no es un respaldo de Pagos Mensuales';
    expect(() => planPagosImport(null, current())).toThrow(message);
    expect(() => planPagosImport([], current())).toThrow(message);
    expect(() => planPagosImport({ accounts: [], transactions: [] }, current())).toThrow(message);
    expect(() => planPagosImport({ payments: 'muchos' }, current())).toThrow(message);
    expect(() => planPagosImport({ payments: [null, 'x'] }, current())).toThrow(message);
  });

  it('rechaza un archivo con una cantidad absurda de pagos', () => {
    const many = Array.from({ length: 301 }, (_, index) => entry(`P${index}`));
    expect(() => plan(many)).toThrow('demasiados pagos');
  });

  it('no modifica lo que recibe', () => {
    const data = backup([entry('WIFI', { paid: true })]);
    const copy = structuredClone(data);
    const state = current({ payments: [{ id: 1, name: 'LUZ', order: 1 }] });
    const stateCopy = structuredClone(state);
    planPagosImport(data, state);
    expect(data).toEqual(copy);
    expect(state).toEqual(stateCopy);
  });
});
