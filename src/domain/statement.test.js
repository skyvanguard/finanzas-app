import { describe, it, expect } from 'vitest';
import {
  CONTINUATION_ATTRIBUTE,
  PERIODS,
  SCOPE,
  buildStatement,
  escapeHtml,
  filterByScope,
  formatLongDate,
  generatedAtLabel,
  isValidRange,
  periodLabel,
  periodRange,
  rangeLabel,
  scopeLabel,
  signedAmount,
  statementBlocks,
  statementFileName,
  statementHtml,
  statementResult,
  transferDirection,
} from './statement';

// Datos inventados. Los ids de subcuenta son propios de cada cuenta: la 1 y la
// 2 tienen una subcuenta con id 1 cada una.
const wallet = {
  id: 1,
  name: 'Billetera',
  type: 'cash',
  subaccounts: [
    { id: 1, name: 'Sobres' },
    { id: 2, name: 'Viajes' },
  ],
};
const bank = { id: 2, name: 'Banco Ficticio', type: 'bank', currency: 'PYG', subaccounts: [{ id: 1, name: 'Reserva' }] };
const dollars = { id: 3, name: 'Ahorro en dólares', type: 'bank', currency: 'USD', subaccounts: [] };
const accounts = [wallet, bank, dollars];
// Id de una cuenta que ya no existe.
const CLOSED = 9;

const categories = [
  { id: 1, name: 'Supermercado', type: 'expense' },
  { id: 2, name: 'Sueldo', type: 'income' },
];

const ALL = { type: SCOPE.ALL };
const inWallet = { type: SCOPE.ACCOUNT, accountId: 1 };
const inBank = { type: SCOPE.ACCOUNT, accountId: 2 };
const inEnvelopes = { type: SCOPE.SUBACCOUNT, accountId: 1, subaccountId: 1 };
const inTrips = { type: SCOPE.SUBACCOUNT, accountId: 1, subaccountId: 2 };

const DECEMBER = { start: '2026-12-01', end: '2026-12-31' };

describe('períodos', () => {
  it('ofrece los cinco períodos con su nombre', () => {
    expect(PERIODS.map((period) => period.id)).toEqual(['daily', 'weekly', 'monthly', 'yearly', 'custom']);
    expect(periodLabel('weekly')).toBe('Semanal');
    expect(periodLabel('custom')).toBe('Personalizado');
  });

  it('diario: empieza y termina el mismo día', () => {
    expect(periodRange('daily', { day: '2026-12-22' })).toEqual({ start: '2026-12-22', end: '2026-12-22' });
  });

  it('semanal: de lunes a domingo de la semana que contiene el día', () => {
    // El 22 de diciembre de 2026 es martes.
    expect(periodRange('weekly', { weekOf: '2026-12-22' })).toEqual({ start: '2026-12-21', end: '2026-12-27' });
  });

  it('semanal: una semana puede empezar en un mes y terminar en el siguiente', () => {
    // El 2 de diciembre de 2026 es miércoles: su lunes cae en noviembre.
    expect(periodRange('weekly', { weekOf: '2026-12-02' })).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });

  it('semanal: una semana puede cruzar de año', () => {
    expect(periodRange('weekly', { weekOf: '2027-01-01' })).toEqual({ start: '2026-12-28', end: '2027-01-03' });
  });

  it('semanal: el domingo cierra la semana que empezó el lunes anterior', () => {
    expect(periodRange('weekly', { weekOf: '2026-12-06' })).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });

  it('semanal: el lunes abre su propia semana', () => {
    expect(periodRange('weekly', { weekOf: '2026-11-30' })).toEqual({ start: '2026-11-30', end: '2026-12-06' });
  });

  it('mensual: del día 1 al último día del mes', () => {
    expect(periodRange('monthly', { year: 2026, month: 12 })).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodRange('monthly', { year: 2026, month: 2 })).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(periodRange('monthly', { year: 2028, month: 2 })).toEqual({ start: '2028-02-01', end: '2028-02-29' });
  });

  it('anual: del 1 de enero al 31 de diciembre', () => {
    expect(periodRange('yearly', { year: 2026 })).toEqual({ start: '2026-01-01', end: '2026-12-31' });
  });

  it('personalizado: usa las fechas Desde y Hasta tal cual', () => {
    expect(periodRange('custom', { from: '2026-11-15', to: '2026-12-10' })).toEqual({
      start: '2026-11-15',
      end: '2026-12-10',
    });
  });

  it('con datos vacíos o imposibles devuelve un rango vacío, nunca fechas inventadas', () => {
    const empty = { start: '', end: '' };
    expect(periodRange('daily', { day: '' })).toEqual(empty);
    expect(periodRange('daily', {})).toEqual(empty);
    expect(periodRange('weekly', { weekOf: '' })).toEqual(empty);
    expect(periodRange('weekly', { weekOf: 'ayer' })).toEqual(empty);
    expect(periodRange('monthly', { year: NaN, month: undefined })).toEqual(empty);
    expect(periodRange('monthly', { year: 2026, month: 13 })).toEqual(empty);
    expect(periodRange('yearly', { year: NaN })).toEqual(empty);
    expect(periodRange('custom', {})).toEqual(empty);
    expect(periodRange('daily')).toEqual(empty);
  });
});

describe('validación del rango', () => {
  it('acepta un rango con fechas reales y en orden, también de un solo día', () => {
    expect(isValidRange({ start: '2026-12-01', end: '2026-12-31' })).toBe(true);
    expect(isValidRange({ start: '2026-12-22', end: '2026-12-22' })).toBe(true);
  });

  it('rechaza Desde posterior a Hasta', () => {
    expect(isValidRange({ start: '2026-12-31', end: '2026-12-01' })).toBe(false);
  });

  it('rechaza fechas vacías, mal escritas o que no existen', () => {
    expect(isValidRange({ start: '', end: '2026-12-01' })).toBe(false);
    expect(isValidRange({ start: '2026-12-01', end: '' })).toBe(false);
    expect(isValidRange({ start: '2026-12-01' })).toBe(false);
    expect(isValidRange({ start: '01/12/2026', end: '31/12/2026' })).toBe(false);
    expect(isValidRange({ start: '2026-02-30', end: '2026-03-01' })).toBe(false);
    expect(isValidRange(undefined)).toBe(false);
  });
});

describe('filtro por cuenta', () => {
  const income = { id: 1, type: 'income', amount: 100, accountId: 1, subaccountId: 1 };
  const expense = { id: 2, type: 'expense', amount: 40, accountId: 1, subaccountId: null };
  const otherExpense = { id: 3, type: 'expense', amount: 15, accountId: 2, subaccountId: 1 };
  const outgoing = { id: 4, type: 'transfer', amount: 30, fromAccountId: 1, fromSubaccountId: 1, toAccountId: 2, toSubaccountId: null };
  const incoming = { id: 5, type: 'transfer', amount: 20, fromAccountId: 2, fromSubaccountId: null, toAccountId: 1, toSubaccountId: 2 };
  const unrelated = { id: 6, type: 'transfer', amount: 5, fromAccountId: 2, fromSubaccountId: null, toAccountId: 3, toSubaccountId: null };
  const all = [income, expense, otherExpense, outgoing, incoming, unrelated];

  it('todas las cuentas: no filtra', () => {
    expect(filterByScope(all, ALL)).toEqual(all);
    expect(filterByScope(all, undefined)).toEqual(all);
  });

  it('una cuenta: sus ingresos y gastos, y las transferencias que salen o entran', () => {
    expect(filterByScope(all, inWallet)).toEqual([income, expense, outgoing, incoming]);
    expect(filterByScope(all, inBank)).toEqual([otherExpense, outgoing, incoming, unrelated]);
  });

  it('una subcuenta: solo lo que la nombra, de cualquiera de los dos lados de una transferencia', () => {
    expect(filterByScope(all, inEnvelopes)).toEqual([income, outgoing]);
    expect(filterByScope(all, inTrips)).toEqual([incoming]);
  });

  it('una subcuenta con el mismo id en otra cuenta no se mezcla', () => {
    const inBankReserve = { type: SCOPE.SUBACCOUNT, accountId: 2, subaccountId: 1 };
    expect(filterByScope(all, inBankReserve)).toEqual([otherExpense]);
  });
});

describe('sentido de una transferencia', () => {
  const walletToBank = { type: 'transfer', amount: 30, fromAccountId: 1, fromSubaccountId: 1, toAccountId: 2, toSubaccountId: null };
  const betweenEnvelopes = { type: 'transfer', amount: 10, fromAccountId: 1, fromSubaccountId: 1, toAccountId: 1, toSubaccountId: 2 };

  it('sale de la cuenta elegida: -1; entra: +1', () => {
    expect(transferDirection(walletToBank, inWallet)).toBe(-1);
    expect(transferDirection(walletToBank, inBank)).toBe(1);
  });

  it('con todas las cuentas, o entre dos partes de la misma cuenta elegida, es neutra', () => {
    expect(transferDirection(walletToBank, ALL)).toBe(0);
    expect(transferDirection(walletToBank, undefined)).toBe(0);
    expect(transferDirection(betweenEnvelopes, inWallet)).toBe(0);
  });

  it('entre subcuentas de una misma cuenta: sale de una y entra en la otra', () => {
    expect(transferDirection(betweenEnvelopes, inEnvelopes)).toBe(-1);
    expect(transferDirection(betweenEnvelopes, inTrips)).toBe(1);
    expect(transferDirection(walletToBank, inTrips)).toBe(0);
  });
});

describe('monto con signo', () => {
  it('un ingreso suma y un gasto resta', () => {
    expect(signedAmount({ type: 'income', amount: 100, accountId: 1 }, ALL)).toBe(100);
    expect(signedAmount({ type: 'expense', amount: 40, accountId: 1 }, ALL)).toBe(-40);
  });

  it('una transferencia suma o resta según el sentido, y no cuenta si es neutra', () => {
    const transfer = { type: 'transfer', amount: 30, fromAccountId: 1, toAccountId: 2 };
    expect(signedAmount(transfer, inWallet)).toBe(-30);
    expect(signedAmount(transfer, inBank)).toBe(30);
    expect(signedAmount(transfer, ALL)).toBe(0);
  });

  it('cualquier otro tipo resta, igual que en los saldos', () => {
    expect(signedAmount({ type: 'cuota', amount: 25, accountId: 1 }, ALL)).toBe(-25);
  });

  it('un monto vacío o inválido vale cero', () => {
    expect(signedAmount({ type: 'expense', amount: undefined, accountId: 1 }, ALL)).toBe(0);
    expect(signedAmount({ type: 'income', amount: 'abc', accountId: 1 }, ALL)).toBe(0);
  });
});

describe('nombre de lo elegido', () => {
  it('todas las cuentas, una cuenta o una subcuenta', () => {
    expect(scopeLabel(ALL, accounts)).toBe('Todas las cuentas');
    expect(scopeLabel(inBank, accounts)).toBe('Banco Ficticio');
    expect(scopeLabel(inTrips, accounts)).toBe('Billetera › Viajes');
  });

  it('si la cuenta o la subcuenta ya no están usa un nombre genérico', () => {
    expect(scopeLabel({ type: SCOPE.ACCOUNT, accountId: CLOSED }, accounts)).toBe('Cuenta');
    expect(scopeLabel({ type: SCOPE.SUBACCOUNT, accountId: 1, subaccountId: 99 }, accounts)).toBe('Billetera › Subdivisión');
  });
});

describe('fechas del extracto', () => {
  it('escribe la fecha completa con mayúscula inicial', () => {
    expect(formatLongDate('2026-12-01')).toBe('Martes, 1 de diciembre de 2026');
  });

  it('el rango de un día es una fecha; el de varios, las dos', () => {
    expect(rangeLabel({ start: '2026-12-22', end: '2026-12-22' })).toBe('Martes, 22 de diciembre de 2026');
    expect(rangeLabel({ start: '2026-11-30', end: '2026-12-06' })).toBe(
      'Lunes, 30 de noviembre de 2026 — Domingo, 6 de diciembre de 2026',
    );
  });

  it('la hora de generación sale de la hora local', () => {
    expect(generatedAtLabel(new Date(2026, 11, 22, 9, 5))).toBe('22/12/2026 09:05');
  });
});

describe('armado del extracto', () => {
  const salary = {
    id: 1,
    type: 'income',
    amount: 1500000,
    description: 'Sueldo de diciembre',
    accountId: 2,
    categoryId: 2,
    date: '2026-12-01',
    createdAt: '2026-12-01T08:00:00-03:00',
  };
  const groceries = {
    id: 2,
    type: 'expense',
    amount: 300000,
    description: '',
    accountId: 1,
    subaccountId: 1,
    categoryId: 1,
    date: '2026-12-05',
    createdAt: '2026-12-05T18:30:00-03:00',
  };
  const withdrawal = {
    id: 3,
    type: 'transfer',
    amount: 200000,
    description: '',
    fromAccountId: 2,
    fromSubaccountId: null,
    toAccountId: 1,
    toSubaccountId: 2,
    date: '2026-12-05',
    createdAt: '2026-12-05T09:00:00-03:00',
  };
  const dollarIncome = {
    id: 4,
    type: 'income',
    amount: 125050,
    currency: 'USD',
    description: 'Trabajo freelance',
    accountId: 3,
    date: '2026-12-10',
    createdAt: '2026-12-10T10:00:00-03:00',
  };
  const dollarExpense = {
    id: 5,
    type: 'expense',
    amount: 5000,
    currency: 'USD',
    description: 'Suscripción',
    accountId: 3,
    date: '2026-12-11',
    createdAt: '2026-12-11T10:00:00-03:00',
  };
  // Movimiento de una cuenta borrada: solo quedan los nombres guardados.
  const closedExpense = {
    id: 6,
    type: 'expense',
    amount: 50000,
    description: 'Cuota del gimnasio',
    accountId: CLOSED,
    subaccountId: 4,
    accountName: 'Cuenta cerrada',
    subaccountName: 'Deportes',
    date: '2026-12-20',
    createdAt: '2026-12-20T07:00:00-03:00',
  };
  const november = { ...groceries, id: 7, date: '2026-11-30' };
  const january = { ...groceries, id: 8, date: '2027-01-01' };
  // Desordenados a propósito.
  const transactions = [closedExpense, january, dollarExpense, groceries, november, dollarIncome, withdrawal, salary];

  const build = (overrides = {}) =>
    buildStatement({ transactions, accounts, categories, range: DECEMBER, scope: ALL, ...overrides });

  it('toma solo los movimientos del rango, con los dos extremos incluidos', () => {
    expect(build().count).toBe(6);
    expect(build({ range: { start: '2026-11-30', end: '2026-12-01' } }).count).toBe(2);
    expect(build({ range: { start: '2027-01-01', end: '2027-01-01' } }).count).toBe(1);
  });

  it('sin movimientos devuelve un extracto vacío', () => {
    const empty = { count: 0, days: [], totals: [], isScoped: false };

    expect(build({ range: { start: '2025-01-01', end: '2025-12-31' } })).toEqual(empty);
    expect(build({ transactions: [] })).toEqual(empty);
  });

  it('agrupa por día en orden de fecha y, dentro del día, por hora de carga', () => {
    const { days } = build();

    expect(days.map((day) => day.date)).toEqual(['2026-12-01', '2026-12-05', '2026-12-10', '2026-12-11', '2026-12-20']);
    // El día 5 se cargó primero la transferencia (9:00) y después el gasto (18:30).
    expect(days[1].rows.map((row) => row.kind)).toEqual(['transfer', 'expense']);
  });

  it('un movimiento sin hora de carga va primero en su día', () => {
    const undated = { ...groceries, id: 9, description: 'Sin hora', createdAt: undefined };
    const { days } = build({ transactions: [groceries, undated], scope: inWallet });

    expect(days[0].rows.map((row) => row.description)).toEqual(['Sin hora', 'Supermercado']);
  });

  it('no modifica la lista que recibe', () => {
    const frozen = Object.freeze([...transactions]);
    const before = [...frozen];

    build({ transactions: frozen });

    expect(frozen).toEqual(before);
  });

  it('cada fila lleva descripción, cuenta, signo y monto en su moneda', () => {
    const { days } = build();
    const [salaryRow] = days[0].rows;
    const [, groceriesRow] = days[1].rows;
    const [dollarRow] = days[2].rows;

    expect(salaryRow).toEqual({
      description: 'Sueldo de diciembre',
      detail: 'Banco Ficticio • Sueldo',
      kind: 'income',
      sign: 1,
      amount: 1500000,
      currency: 'PYG',
    });
    // Sin descripción se usa la categoría.
    expect(groceriesRow).toEqual({
      description: 'Supermercado',
      detail: 'Billetera › Sobres • Supermercado',
      kind: 'expense',
      sign: -1,
      amount: 300000,
      currency: 'PYG',
    });
    expect(dollarRow).toMatchObject({ detail: 'Ahorro en dólares', sign: 1, amount: 125050, currency: 'USD' });
  });

  it('sin descripción ni categoría dice "Sin descripción"', () => {
    const bare = { ...groceries, categoryId: null };
    const { days } = build({ transactions: [bare] });

    expect(days[0].rows[0]).toMatchObject({ description: 'Sin descripción', detail: 'Billetera › Sobres' });
  });

  it('una transferencia muestra origen y destino, y su signo depende de la cuenta elegida', () => {
    const rowFor = (scope) => build({ scope }).days.flatMap((day) => day.rows).find((row) => row.kind === 'transfer');

    expect(rowFor(ALL)).toEqual({
      description: 'Transferencia',
      detail: 'Banco Ficticio → Billetera › Viajes',
      kind: 'transfer',
      sign: 0,
      amount: 200000,
      currency: 'PYG',
    });
    expect(rowFor(inBank).sign).toBe(-1);
    expect(rowFor(inWallet).sign).toBe(1);
  });

  it('de una cuenta borrada muestra los nombres guardados en el movimiento', () => {
    const { days } = build();
    const closedRow = days.at(-1).rows[0];

    expect(closedRow).toMatchObject({ description: 'Cuota del gimnasio', detail: 'Cuenta cerrada › Deportes' });
  });

  it('de una cuenta borrada sin nombre guardado dice "Cuenta eliminada"', () => {
    const orphanExpense = { id: 1, type: 'expense', amount: 1000, description: 'Viejo', accountId: CLOSED, categoryId: 1, date: '2026-12-02' };
    const orphanTransfer = { id: 2, type: 'transfer', amount: 500, fromAccountId: CLOSED, toAccountId: 1, date: '2026-12-03' };
    const { days } = build({ transactions: [orphanExpense, orphanTransfer] });

    expect(days[0].rows[0].detail).toBe('Cuenta eliminada • Supermercado');
    expect(days[1].rows[0].detail).toBe('Cuenta eliminada → Billetera');
  });

  it('el resumen va por moneda y nunca suma guaraníes con dólares', () => {
    expect(build().totals).toEqual([
      { currency: 'PYG', count: 4, income: 1500000, expense: 350000, transfers: 200000, transfersIn: 0, transfersOut: 0, net: 1150000 },
      { currency: 'USD', count: 2, income: 125050, expense: 5000, transfers: 0, transfersIn: 0, transfersOut: 0, net: 120050 },
    ]);
  });

  it('el saldo neto de una cuenta cuenta las transferencias que entran y salen', () => {
    // Banco: +1.500.000 de sueldo y -200.000 que salieron a la billetera.
    expect(build({ scope: inBank }).totals).toEqual([
      { currency: 'PYG', count: 2, income: 1500000, expense: 0, transfers: 200000, transfersIn: 0, transfersOut: 200000, net: 1300000 },
    ]);
    // Billetera: -300.000 de supermercado y +200.000 que entraron del banco.
    expect(build({ scope: inWallet }).totals).toEqual([
      { currency: 'PYG', count: 2, income: 0, expense: 300000, transfers: 200000, transfersIn: 200000, transfersOut: 0, net: -100000 },
    ]);
  });

  it('en una cuenta, lo recibido y lo enviado por transferencia van por separado y el neto cierra', () => {
    const BANK = inBank.accountId;
    const OTHER = inWallet.accountId;
    const transfers = [
      { id: 1, type: 'transfer', amount: 100000, fromAccountId: OTHER, toAccountId: BANK, date: '2026-12-02' },
      { id: 2, type: 'transfer', amount: 30000, fromAccountId: BANK, toAccountId: OTHER, date: '2026-12-03' },
      { id: 3, type: 'transfer', amount: 5000, fromAccountId: BANK, fromSubaccountId: 1, toAccountId: BANK, toSubaccountId: 2, date: '2026-12-04' },
      { id: 4, type: 'income', amount: 50000, accountId: BANK, date: '2026-12-05' },
      { id: 5, type: 'expense', amount: 20000, accountId: BANK, date: '2026-12-06' },
    ];

    const statement = build({ transactions: transfers, scope: inBank });
    const [total] = statement.totals;

    expect(statement.isScoped).toBe(true);
    expect(total).toMatchObject({ transfers: 135000, transfersIn: 100000, transfersOut: 30000, net: 100000 });
    expect(total.net).toBe(total.income - total.expense + total.transfersIn - total.transfersOut);
  });

  it('con todas las cuentas ninguna transferencia entra ni sale', () => {
    const statement = build();

    expect(statement.isScoped).toBe(false);
    for (const total of statement.totals) {
      expect(total.net).toBe(total.income - total.expense);
    }
  });

  it('una subcuenta solo cuenta lo suyo', () => {
    expect(build({ scope: inTrips }).totals).toEqual([
      { currency: 'PYG', count: 1, income: 0, expense: 0, transfers: 200000, transfersIn: 200000, transfersOut: 0, net: 200000 },
    ]);
  });

  it('un extracto solo en dólares no trae resumen en guaraníes', () => {
    const statement = build({ scope: { type: SCOPE.ACCOUNT, accountId: 3 } });

    expect(statement.count).toBe(2);
    expect(statement.totals.map((total) => total.currency)).toEqual(['USD']);
  });
});

describe('escape de HTML', () => {
  it('neutraliza los caracteres con significado en HTML', () => {
    expect(escapeHtml('<img src=x onerror="alert(1)"> & \'algo\'')).toBe(
      '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; &#39;algo&#39;',
    );
  });

  it('acepta valores que no son texto', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(15)).toBe('15');
  });

  it('lo que no es texto ni número (datos rotos de un backup) queda vacío, sin fallar', () => {
    expect(escapeHtml({ toString: null })).toBe('');
    expect(escapeHtml(['<b>'])).toBe('');
    expect(escapeHtml(true)).toBe('');
  });
});

describe('HTML del extracto', () => {
  const meta = {
    periodLabel: 'Mensual',
    rangeLabel: 'Martes, 1 de diciembre de 2026 — Jueves, 31 de diciembre de 2026',
    scopeLabel: 'Todas las cuentas',
    generatedAt: '22/12/2026 09:05',
  };
  const guaraniTransactions = [
    { id: 1, type: 'income', amount: 1500000, description: 'Sueldo', accountId: 2, date: '2026-12-01' },
    { id: 2, type: 'expense', amount: 300000, description: 'Supermercado', accountId: 1, date: '2026-12-05' },
    { id: 3, type: 'transfer', amount: 200000, fromAccountId: 2, toAccountId: 1, date: '2026-12-05' },
  ];
  const dollarTransactions = [
    { id: 4, type: 'income', amount: 125050, currency: 'USD', description: 'Freelance', accountId: 3, date: '2026-12-10' },
    { id: 5, type: 'expense', amount: 5000, currency: 'USD', description: 'Suscripción', accountId: 3, date: '2026-12-11' },
  ];
  const htmlFor = (transactions, scope = ALL, metaOverrides = {}) =>
    statementHtml({
      ...buildStatement({ transactions, accounts, categories, range: DECEMBER, scope }),
      meta: { ...meta, ...metaOverrides },
    });

  const blocksFor = (transactions, scope = ALL) =>
    statementBlocks({ ...buildStatement({ transactions, accounts, categories, range: DECEMBER, scope }), meta });
  // Bloques de los movimientos: todos menos el encabezado y el cierre (donde está el resumen).
  const rowBlocksFor = (transactions, scope) => blocksFor(transactions, scope).slice(1, -1);

  it('cada fila lleva su signo: + un ingreso, − un gasto y ninguno una transferencia neutra', () => {
    const [income, expense, transfer] = rowBlocksFor(guaraniTransactions);

    expect(income).toContain('>+1.500.000<');
    expect(expense).toContain('>−300.000<');
    expect(transfer).toContain('>200.000<');
    expect(transfer).not.toContain('+200.000');
    expect(transfer).not.toContain('−200.000');
  });

  it('en el extracto de una cuenta, la fila de una transferencia lleva el signo de su sentido', () => {
    const [, incoming] = rowBlocksFor(guaraniTransactions, inWallet);
    const [, outgoing] = rowBlocksFor(guaraniTransactions, inBank);

    expect(incoming).toContain('>+200.000<');
    expect(outgoing).toContain('>−200.000<');
  });

  it('con dos monedas cada fila lleva la unidad de la suya', () => {
    const rows = rowBlocksFor([...guaraniTransactions, ...dollarTransactions]);

    expect(rows[0]).toContain('>+1.500.000 Gs<');
    expect(rows[1]).toContain('>−300.000 Gs<');
    expect(rows[2]).toContain('>200.000 Gs<');
    expect(rows[3]).toContain('>+1.250,50 US$<');
    expect(rows[4]).toContain('>−50,00 US$<');
  });

  it('los movimientos que siguen al primero del día llevan, oculto, el título para una página nueva', () => {
    const [firstOfDayOne, firstOfDayFive, secondOfDayFive] = rowBlocksFor(guaraniTransactions);

    expect(secondOfDayFive).toContain(`${CONTINUATION_ATTRIBUTE} style="display:none;`);
    expect(secondOfDayFive).toContain('Sábado, 5 de diciembre de 2026 (continuación)');
    expect(firstOfDayOne).not.toContain(CONTINUATION_ATTRIBUTE);
    expect(firstOfDayFive).not.toContain(CONTINUATION_ATTRIBUTE);
  });

  it('un texto largo sin espacios se parte en vez de pisar el monto', () => {
    const [row] = rowBlocksFor([{ ...guaraniTransactions[0], description: 'REF'.repeat(60) }]);

    expect(row).toContain('overflow-wrap:break-word');
  });

  it('solo con guaraníes se lee como siempre: montos sin unidad y un único resumen', () => {
    const html = htmlFor(guaraniTransactions);

    expect(html).toContain('Extracto de movimientos');
    expect(html).toContain('Montos en Guaraníes (Gs)');
    expect(html).toContain('>+1.500.000<');
    expect(html).toContain('>−300.000<');
    // Con todas las cuentas una transferencia no suma ni resta: va sin signo.
    expect(html).toContain('>200.000<');
    expect(html).toContain('<b>3</b>');
    expect(html).toContain('>+1.200.000 Gs<');
    expect(html).not.toContain('US$');
    expect(html.match(/Saldo neto del período/g)).toHaveLength(1);
  });

  it('muestra el período, el rango, la cuenta y la hora de generación', () => {
    const html = htmlFor(guaraniTransactions);

    expect(html).toContain('Mensual');
    expect(html).toContain(meta.rangeLabel);
    expect(html).toContain('Todas las cuentas');
    expect(html).toContain('22/12/2026 09:05');
    expect(html).toContain('Martes, 1 de diciembre de 2026');
    expect(html).toContain('Sábado, 5 de diciembre de 2026');
  });

  it('un saldo neto negativo se escribe con signo menos', () => {
    const html = htmlFor(guaraniTransactions, inWallet);

    expect(html).toContain('>−100.000 Gs<');
    expect(html).toContain('>+200.000<');
  });

  it('con todas las cuentas las transferencias van en un solo total, sin signo', () => {
    const html = htmlFor(guaraniTransactions);

    expect(html).toContain('Movido entre cuentas:');
    expect(html).not.toContain('Transferencias recibidas');
    expect(html).not.toContain('Transferencias enviadas');
  });

  it('en una cuenta separa las transferencias recibidas de las enviadas, con su signo', () => {
    const html = htmlFor(guaraniTransactions, inWallet);

    expect(html).toContain('Transferencias recibidas:</span> <b style="color:#7c3aed;white-space:nowrap;">+200.000</b>');
    expect(html).toContain('Transferencias enviadas:</span> <b style="color:#7c3aed;white-space:nowrap;">−0</b>');
    expect(html).not.toContain('Movido entre cuentas');
    expect(html).not.toContain('Movido dentro de la cuenta');
  });

  it('lo movido entre subdivisiones de la misma cuenta se muestra aparte, sin signo', () => {
    const bank = inBank.accountId;
    const internal = { id: 9, type: 'transfer', amount: 5000, fromAccountId: bank, fromSubaccountId: 1, toAccountId: bank, toSubaccountId: 2, date: '2026-12-04' };
    const html = htmlFor([...guaraniTransactions, internal], inBank);

    expect(html).toContain('Movido dentro de la cuenta:</span> <b style="color:#7c3aed;white-space:nowrap;">5.000</b>');
  });

  it('con guaraníes y dólares cada monto lleva su unidad y hay un resumen por moneda', () => {
    const html = htmlFor([...guaraniTransactions, ...dollarTransactions]);

    expect(html).toContain('Montos en Guaraníes (Gs) y Dólares (US$), sin convertir');
    expect(html).toContain('>+1.500.000 Gs<');
    expect(html).toContain('>−300.000 Gs<');
    expect(html).toContain('>+1.250,50 US$<');
    expect(html).toContain('>−50,00 US$<');
    expect(html.match(/Saldo neto del período/g)).toHaveLength(2);
    expect(html).toContain('>+1.200.000 Gs<');
    expect(html).toContain('>+1.200,50 US$<');
    // Ningún total mezcla las dos monedas: 1.500.000 + 125.050 sería 1.625.050.
    expect(html).not.toContain('1.625.050');
  });

  it('solo con dólares los montos llevan US$ y no aparece ningún resumen en guaraníes', () => {
    const html = htmlFor(dollarTransactions, { type: SCOPE.ACCOUNT, accountId: 3 });

    expect(html).toContain('Montos en Dólares (US$)');
    expect(html).toContain('>+1.250,50 US$<');
    expect(html).toContain('>+1.200,50 US$<');
    expect(html).not.toContain(' Gs');
    expect(html.match(/Saldo neto del período/g)).toHaveLength(1);
  });

  it('escapa descripciones, nombres de cuenta y de categoría', () => {
    const hostileAccounts = [{ id: 1, name: '<b>Cuenta</b>', subaccounts: [{ id: 1, name: '"Sub" & co' }] }];
    const hostileCategories = [{ id: 1, name: '<i>Categoría</i>' }];
    const hostile = [
      {
        id: 1,
        type: 'expense',
        amount: 1000,
        description: '<script>alert("x")</script>',
        accountId: 1,
        subaccountId: 1,
        categoryId: 1,
        date: '2026-12-05',
      },
    ];
    const html = statementHtml({
      ...buildStatement({ transactions: hostile, accounts: hostileAccounts, categories: hostileCategories, range: DECEMBER, scope: ALL }),
      meta: { ...meta, scopeLabel: '<b>Cuenta</b> › "Sub" & co', periodLabel: '<u>Mensual</u>' },
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Cuenta</b>');
    expect(html).not.toContain('<i>');
    expect(html).not.toContain('<u>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;Cuenta&lt;/b&gt; › &quot;Sub&quot; &amp; co • &lt;i&gt;Categoría&lt;/i&gt;');
  });

  it('se arma con bloques que van enteros en una página: encabezado, uno por movimiento y el cierre', () => {
    const statement = { ...buildStatement({ transactions: guaraniTransactions, accounts, categories, range: DECEMBER, scope: ALL }), meta };
    const blocks = statementBlocks(statement);

    // 3 movimientos en 2 días: el título de cada día va pegado a su primer movimiento.
    expect(blocks).toHaveLength(1 + 3 + 1);
    expect(blocks[0]).toContain('Extracto de movimientos');
    expect(blocks[1]).toContain('Martes, 1 de diciembre de 2026');
    expect(blocks[1]).toContain('Sueldo');
    expect(blocks[2]).toContain('Sábado, 5 de diciembre de 2026');
    expect(blocks[2]).toContain('Supermercado');
    expect(blocks[3]).toContain('Transferencia');
    expect(blocks[4]).toContain('Resumen del período');
    expect(blocks[4]).toContain('Generado localmente en tu dispositivo');
    blocks.forEach((block) => {
      expect(block.trim().startsWith('<div')).toBe(true);
      expect(block.trim().endsWith('</div>')).toBe(true);
    });
  });

  it('el HTML es una sola hoja con esos bloques adentro, en orden', () => {
    const statement = { ...buildStatement({ transactions: guaraniTransactions, accounts, categories, range: DECEMBER, scope: ALL }), meta };
    const html = statementHtml(statement).trim();

    expect(html.startsWith('<div style="padding:40px 44px;')).toBe(true);
    expect(html.endsWith('</div>')).toBe(true);
    expect(html).toContain(statementBlocks(statement).join(''));
  });

  it('usa la tipografía que trae la app, sin depender de internet', () => {
    const html = htmlFor(guaraniTransactions);

    expect(html).toContain("font-family:'Inter Variable',");
    expect(html).not.toMatch(/https?:\/\//);
  });
});

describe('nombre del archivo', () => {
  it('lleva la cuenta y el rango', () => {
    expect(statementFileName('Todas las cuentas', DECEMBER)).toBe(
      'extracto-todas-las-cuentas-2026-12-01_a_2026-12-31.pdf',
    );
  });

  it('quita acentos, símbolos y guiones sobrantes', () => {
    expect(statementFileName('  Ñandutí › Ahorro/Viajes (2026)  ', DECEMBER)).toBe(
      'extracto-nanduti-ahorro-viajes-2026-2026-12-01_a_2026-12-31.pdf',
    );
  });

  it('recorta un nombre muy largo para que el archivo se pueda guardar', () => {
    const fileName = statementFileName('Cuenta de ahorro '.repeat(40), DECEMBER);

    expect(fileName.length).toBeLessThanOrEqual(120);
    expect(fileName).toMatch(/^extracto-cuenta-de-ahorro-[a-z-]*[a-z]-2026-12-01_a_2026-12-31\.pdf$/);
  });

  it('sin un nombre aprovechable usa "movimientos"', () => {
    expect(statementFileName('', DECEMBER)).toBe('extracto-movimientos-2026-12-01_a_2026-12-31.pdf');
    expect(statementFileName('›››', DECEMBER)).toBe('extracto-movimientos-2026-12-01_a_2026-12-31.pdf');
    expect(statementFileName(undefined, DECEMBER)).toBe('extracto-movimientos-2026-12-01_a_2026-12-31.pdf');
  });
});

describe('mensaje del resultado', () => {
  it('sin movimientos avisa que no hay nada para ese período y cuenta', () => {
    expect(statementResult({ count: 0, outcome: null })).toEqual({
      type: 'error',
      text: 'No hay movimientos para el período y la cuenta seleccionados.',
    });
  });

  it('descargado o compartido: dice cuántos movimientos tiene', () => {
    expect(statementResult({ count: 1, outcome: 'downloaded' })).toEqual({
      type: 'ok',
      text: 'Extracto generado: 1 movimiento.',
    });
    expect(statementResult({ count: 12, outcome: 'shared' })).toEqual({
      type: 'ok',
      text: 'Extracto generado: 12 movimientos.',
    });
  });

  it('si se cerró el menú de compartir no afirma que se guardó', () => {
    const result = statementResult({ count: 12, outcome: 'cancelled' });

    expect(result.type).toBe('ok');
    expect(result.text).toBe('Extracto generado: 12 movimientos. Si cerraste el menú sin elegir un destino, no se guardó.');
    expect(result.text).not.toMatch(/descarg/i);
  });

  it('si el usuario canceló mientras se generaba, dice que no hay archivo', () => {
    expect(statementResult({ count: 12, outcome: 'aborted' })).toEqual({
      type: 'info',
      text: 'Cancelaste el extracto: no se generó ningún archivo.',
    });
  });
});
