import { describe, it, expect } from 'vitest';
import {
  EXPENSE_MODE,
  MARK_MODE,
  TRANSFER_MODE,
  destinationAccounts,
  enteredAmount,
  fieldsAfterAccountChange,
  fieldsAfterDestinationChange,
  fieldsAfterIdChange,
  initialRegisterFields,
  movementFrom,
  registerProblem,
} from './paymentRegister';

const TODAY = '2026-12-24';

const accounts = [
  { id: 1, name: 'Banco', currency: 'PYG', subaccounts: [{ id: 1, name: 'Alquiler' }, { id: 2, name: 'Luz' }] },
  { id: 2, name: 'Billetera', currency: 'PYG', subaccounts: [] },
  { id: 3, name: 'Dólares', currency: 'USD' },
];
const categories = [{ id: 5, name: 'Techo', type: 'expense' }, { id: 6, name: 'Sueldo', type: 'income' }];

const payment = (fields = {}) => ({ id: 1, name: 'ALQUILER', amount: 1500000, currency: 'PYG', remembered: null, ...fields });

const fields = (overrides = {}) => ({ ...initialRegisterFields(payment(), accounts, categories, TODAY), ...overrides });

describe('con qué se abre el registro de un pago', () => {
  it('la primera vez: gasto por el monto previsto, hoy, y sin cuenta elegida', () => {
    expect(initialRegisterFields(payment(), accounts, categories, TODAY)).toEqual({
      mode: EXPENSE_MODE,
      amount: '1.500.000',
      date: TODAY,
      accountId: null,
      subaccountId: null,
      categoryId: null,
      toAccountId: null,
      toSubaccountId: null,
    });
  });

  it('un pago variable abre con el monto vacío', () => {
    expect(initialRegisterFields(payment({ amount: null }), accounts, categories, TODAY).amount).toBe('');
  });

  it('propone lo que se usó la última vez', () => {
    const remembered = { type: 'transfer', accountId: 2, subaccountId: null, toAccountId: 1, toSubaccountId: 2, categoryId: 5 };
    expect(initialRegisterFields(payment({ remembered }), accounts, categories, TODAY)).toMatchObject({
      mode: TRANSFER_MODE,
      accountId: 2,
      toAccountId: 1,
      toSubaccountId: 2,
      categoryId: 5,
    });
  });

  it('un pago en dólares muestra el monto con centavos y solo recuerda cuentas en dólares', () => {
    const dollars = payment({ currency: 'USD', amount: 1299, remembered: { type: 'expense', accountId: 1 } });
    expect(initialRegisterFields(dollars, accounts, categories, TODAY)).toMatchObject({ amount: '12,99', accountId: null });
  });

  it('sin cuentas en la moneda del pago solo queda marcarlo', () => {
    const onlyDollars = accounts.filter((account) => account.currency === 'USD');
    expect(initialRegisterFields(payment(), onlyDollars, categories, TODAY).mode).toBe(MARK_MODE);
  });

  it('si lo recordado tiene la misma cuenta de origen y destino, el destino queda sin elegir', () => {
    const remembered = { type: 'transfer', accountId: 1, toAccountId: 1, toSubaccountId: 2 };
    expect(initialRegisterFields(payment({ remembered }), accounts, categories, TODAY)).toMatchObject({
      accountId: 1,
      toAccountId: null,
      toSubaccountId: null,
    });
  });
});

describe('elegir cuentas', () => {
  it('cambiar la cuenta vuelve la subdivisión a general', () => {
    const changed = fieldsAfterAccountChange(fields({ accountId: 1, subaccountId: 2 }), '2');
    expect(changed).toMatchObject({ accountId: 2, subaccountId: null });
  });

  it('si la cuenta elegida era el destino, el destino queda sin elegir', () => {
    const changed = fieldsAfterAccountChange(fields({ accountId: 2, toAccountId: 1, toSubaccountId: 2 }), '1');
    expect(changed).toMatchObject({ accountId: 1, toAccountId: null, toSubaccountId: null });
  });

  it('elegir "ninguna" deja la cuenta en null y no toca el destino', () => {
    const changed = fieldsAfterAccountChange(fields({ accountId: 2, toAccountId: 1 }), '');
    expect(changed).toMatchObject({ accountId: null, toAccountId: 1 });
  });

  it('cambiar el destino vuelve su subdivisión a general', () => {
    const changed = fieldsAfterDestinationChange(fields({ toAccountId: 1, toSubaccountId: 2 }), '2');
    expect(changed).toMatchObject({ toAccountId: 2, toSubaccountId: null });
  });

  it('los demás desplegables guardan el id como número, o null si se elige "ninguno"', () => {
    expect(fieldsAfterIdChange(fields(), 'categoryId', '5').categoryId).toBe(5);
    expect(fieldsAfterIdChange(fields({ subaccountId: 2 }), 'subaccountId', '').subaccountId).toBeNull();
    expect(fieldsAfterIdChange(fields(), 'toSubaccountId', 'x').toSubaccountId).toBeNull();
  });

  it('se puede transferir a las demás cuentas de la misma moneda', () => {
    const names = destinationAccounts(fields({ accountId: 1 }), payment(), accounts).map((account) => account.name);
    expect(names).toEqual(['Billetera']);
  });

  it('no cambia los campos que recibe', () => {
    const original = fields({ accountId: 1, subaccountId: 2 });
    const copy = { ...original };
    fieldsAfterAccountChange(original, '2');
    fieldsAfterDestinationChange(original, '2');
    fieldsAfterIdChange(original, 'categoryId', '5');
    expect(original).toEqual(copy);
  });
});

describe('qué falta para poder guardar', () => {
  it('solo marcar no pide nada', () => {
    expect(registerProblem(fields({ mode: MARK_MODE, amount: '' }), payment(), accounts)).toBeNull();
  });

  it('un gasto pide monto, fecha y cuenta', () => {
    expect(registerProblem(fields({ amount: '' }), payment(), accounts)).toBe('Escribe el monto del pago');
    expect(registerProblem(fields({ amount: '0' }), payment(), accounts)).toBe('Escribe el monto del pago');
    expect(registerProblem(fields({ date: '' }), payment(), accounts)).toBe('Elige la fecha del pago');
    expect(registerProblem(fields(), payment(), accounts)).toBe('Elige la cuenta de pago');
    expect(registerProblem(fields({ accountId: 1 }), payment(), accounts)).toBeNull();
  });

  it('una cuenta de otra moneda no sirve', () => {
    expect(registerProblem(fields({ accountId: 3 }), payment(), accounts)).toBe('Elige la cuenta de pago');
  });

  it('una transferencia pide además un destino distinto', () => {
    const transfer = fields({ mode: TRANSFER_MODE });
    expect(registerProblem(transfer, payment(), accounts)).toBe('Elige de qué cuenta sale la plata');
    expect(registerProblem({ ...transfer, accountId: 2 }, payment(), accounts)).toBe('Elige la cuenta de destino');
    expect(registerProblem({ ...transfer, accountId: 2, toAccountId: 2 }, payment(), accounts)).toBe('Elige la cuenta de destino');
    expect(registerProblem({ ...transfer, accountId: 2, toAccountId: 1 }, payment(), accounts)).toBeNull();
  });
});

describe('el movimiento que se guarda', () => {
  it('lee el monto escrito en la moneda del pago', () => {
    expect(enteredAmount(fields({ amount: '1.480.000' }), payment())).toBe(1480000);
    expect(enteredAmount(fields({ amount: '12,99' }), payment({ currency: 'USD' }))).toBe(1299);
    expect(enteredAmount(fields({ amount: '' }), payment())).toBe(0);
  });

  it('un gasto lleva cuenta, subdivisión y categoría', () => {
    const expense = fields({ amount: '1.480.000', accountId: 1, subaccountId: 1, categoryId: 5, toAccountId: 2 });
    expect(movementFrom(expense, payment(), accounts)).toEqual({
      type: 'expense',
      amount: 1480000,
      date: TODAY,
      accountId: 1,
      subaccountId: 1,
      categoryId: 5,
    });
  });

  it('una transferencia lleva origen y destino, sin categoría', () => {
    const transfer = fields({ mode: TRANSFER_MODE, accountId: 2, toAccountId: 1, toSubaccountId: 2, categoryId: 5 });
    expect(movementFrom(transfer, payment(), accounts)).toEqual({
      type: 'transfer',
      amount: 1500000,
      date: TODAY,
      fromAccountId: 2,
      fromSubaccountId: null,
      toAccountId: 1,
      toSubaccountId: 2,
    });
  });

  it('una subdivisión que no es de la cuenta elegida no se guarda', () => {
    const expense = fields({ accountId: 2, subaccountId: 1 });
    expect(movementFrom(expense, payment(), accounts).subaccountId).toBeNull();
  });
});
