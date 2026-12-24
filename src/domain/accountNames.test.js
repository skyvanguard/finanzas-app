import { describe, it, expect } from 'vitest';
import {
  FROM_SIDE,
  TO_SIDE,
  accountOptionLabel,
  deletedSubaccountLabel,
  displayAccountName,
  displaySubaccountName,
  stampAccountNames,
  withAccountNames,
} from './accountNames';

const bank = { id: 1, name: 'Banco', subaccounts: [{ id: 1, name: 'Ahorro' }, { id: 2, name: 'Viaje' }] };
const cash = { id: 2, name: 'Efectivo' };
const accounts = [bank, cash];
const accountsById = new Map(accounts.map((account) => [account.id, account]));
// Ids de cuentas que ya no existen.
const CLOSED = 8;
const OTHER_CLOSED = 9;

describe('withAccountNames', () => {
  it('un ingreso o gasto guarda el nombre de su cuenta y, si tiene, el de su subcuenta', () => {
    const expense = { type: 'expense', amount: 10, accountId: 1, subaccountId: 2 };
    const income = { type: 'income', amount: 10, accountId: 2, subaccountId: null };

    expect(withAccountNames(expense, accountsById)).toEqual({ ...expense, accountName: 'Banco', subaccountName: 'Viaje' });
    expect(withAccountNames(income, accountsById)).toEqual({ ...income, accountName: 'Efectivo' });
    expect(withAccountNames(income, accountsById)).not.toHaveProperty('subaccountName');
  });

  it('una transferencia guarda los nombres de origen y destino', () => {
    const transfer = { type: 'transfer', fromAccountId: 1, fromSubaccountId: 1, toAccountId: 2, toSubaccountId: null };
    const named = withAccountNames(transfer, accountsById);

    expect(named).toEqual({ ...transfer, fromAccountName: 'Banco', fromSubaccountName: 'Ahorro', toAccountName: 'Efectivo' });
    expect(named).not.toHaveProperty('toSubaccountName');
    expect(named).not.toHaveProperty('accountName');
  });

  it('si la cuenta ya no existe conserva los nombres guardados', () => {
    const expense = { type: 'expense', accountId: CLOSED, subaccountId: 3, accountName: 'Cerrada', subaccountName: 'Fondo' };
    const transfer = {
      type: 'transfer', fromAccountId: CLOSED, fromSubaccountId: 3, toAccountId: 1,
      fromAccountName: 'Cerrada', fromSubaccountName: 'Fondo', toAccountName: 'Nombre anterior',
    };

    expect(withAccountNames(expense, accountsById)).toEqual(expense);
    expect(withAccountNames(transfer, accountsById)).toEqual({ ...transfer, toAccountName: 'Banco' });
  });

  it('si no hay cuenta ni nombre guardado no inventa nada', () => {
    const named = withAccountNames({ type: 'expense', accountId: CLOSED, subaccountId: 3 }, accountsById);

    expect(named).not.toHaveProperty('accountName');
    expect(named).not.toHaveProperty('subaccountName');
  });

  it('si la subcuenta se borró pero la cuenta sigue, conserva el nombre guardado de la subcuenta', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 7, accountName: 'Nombre anterior', subaccountName: 'Borrada' };

    expect(withAccountNames(expense, accountsById)).toEqual({ ...expense, accountName: 'Banco', subaccountName: 'Borrada' });
  });

  it('al quitar la subcuenta se quita su nombre', () => {
    const previous = { type: 'expense', accountId: 1, subaccountId: 2, accountName: 'Banco', subaccountName: 'Viaje' };
    const named = withAccountNames({ ...previous, subaccountId: null }, accountsById, previous);

    expect(named.accountName).toBe('Banco');
    expect(named).not.toHaveProperty('subaccountName');
  });

  it('al cambiar de tipo quedan solo los nombres del tipo nuevo', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 1, accountName: 'Banco', subaccountName: 'Ahorro' };
    const asTransfer = {
      ...expense, type: 'transfer', accountId: null, subaccountId: null, fromAccountId: 1, toAccountId: 2,
    };
    const named = withAccountNames(asTransfer, accountsById, expense);

    expect(named).toMatchObject({ fromAccountName: 'Banco', toAccountName: 'Efectivo' });
    expect(named).not.toHaveProperty('accountName');
    expect(named).not.toHaveProperty('subaccountName');

    const backToExpense = withAccountNames({ ...named, type: 'expense', accountId: 2, fromAccountId: null, toAccountId: null }, accountsById, named);
    expect(backToExpense.accountName).toBe('Efectivo');
    expect(backToExpense).not.toHaveProperty('fromAccountName');
    expect(backToExpense).not.toHaveProperty('toAccountName');
  });

  it('el nombre guardado sigue a su cuenta aunque cambie de lado', () => {
    const previous = {
      type: 'transfer', fromAccountId: CLOSED, toAccountId: OTHER_CLOSED, fromAccountName: 'Cerrada', toAccountName: 'Otra cerrada',
    };
    const swapped = { ...previous, fromAccountId: OTHER_CLOSED, toAccountId: CLOSED };
    const asExpense = { ...previous, type: 'expense', accountId: CLOSED, fromAccountId: null, toAccountId: null };

    expect(withAccountNames(swapped, accountsById, previous)).toMatchObject({
      fromAccountName: 'Otra cerrada', toAccountName: 'Cerrada',
    });
    expect(withAccountNames(asExpense, accountsById, previous).accountName).toBe('Cerrada');
  });

  it('al pasar a otra cuenta no hereda el nombre de la subcuenta anterior', () => {
    const previous = { type: 'expense', accountId: CLOSED, subaccountId: 3, accountName: 'Cerrada', subaccountName: 'Fondo' };
    const named = withAccountNames({ ...previous, accountId: 2 }, accountsById, previous);

    expect(named.accountName).toBe('Efectivo');
    expect(named).not.toHaveProperty('subaccountName');
  });

  it('no modifica el movimiento recibido', () => {
    const expense = Object.freeze({ type: 'expense', accountId: 1, subaccountId: 1, accountName: 'Nombre anterior' });

    expect(withAccountNames(expense, accountsById).accountName).toBe('Banco');
    expect(expense.accountName).toBe('Nombre anterior');
  });
});

describe('stampAccountNames', () => {
  it('escribe los nombres actuales de las cuentas dadas y deja igual el otro lado', () => {
    const transfer = {
      type: 'transfer', fromAccountId: 1, fromSubaccountId: 2, toAccountId: CLOSED,
      fromAccountName: 'Nombre anterior', toAccountName: 'Cerrada', accountName: null,
    };

    expect(stampAccountNames(transfer, new Map([[1, bank]]))).toEqual({
      ...transfer, fromAccountName: 'Banco', fromSubaccountName: 'Viaje',
    });
  });

  it('devuelve el mismo objeto si no hay nada que escribir', () => {
    const ofOtherAccount = { type: 'expense', accountId: 2, accountName: 'Nombre anterior' };
    const upToDate = { type: 'expense', accountId: 1, subaccountId: 1, accountName: 'Banco', subaccountName: 'Ahorro' };

    expect(stampAccountNames(ofOtherAccount, new Map([[1, bank]]))).toBe(ofOtherAccount);
    expect(stampAccountNames(upToDate, accountsById)).toBe(upToDate);
  });

  it('con onlyMissing completa lo que falta sin tocar lo ya guardado', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 1, accountName: 'Nombre anterior' };
    const transfer = { type: 'transfer', fromAccountId: 1, toAccountId: CLOSED, fromAccountName: null, toAccountName: null };

    expect(stampAccountNames(expense, accountsById, { onlyMissing: true })).toEqual({ ...expense, subaccountName: 'Ahorro' });
    expect(stampAccountNames(transfer, accountsById, { onlyMissing: true })).toEqual({ ...transfer, fromAccountName: 'Banco' });
  });

  it('con onlyMissing devuelve el mismo objeto si ya tiene sus nombres o la cuenta no existe', () => {
    const complete = { type: 'expense', accountId: 1, subaccountId: 1, accountName: 'Nombre anterior', subaccountName: 'Otro' };
    const orphan = { type: 'expense', accountId: CLOSED, subaccountId: 3 };

    expect(stampAccountNames(complete, accountsById, { onlyMissing: true })).toBe(complete);
    expect(stampAccountNames(orphan, accountsById, { onlyMissing: true })).toBe(orphan);
  });
});

describe('nombres a mostrar', () => {
  it('si la cuenta existe muestra su nombre actual, no el guardado', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 2, accountName: 'Nombre anterior', subaccountName: 'Otro' };

    expect(displayAccountName(expense, accounts)).toBe('Banco');
    expect(displaySubaccountName(expense, accounts)).toBe('Viaje');
  });

  it('si la cuenta se borró muestra el nombre guardado, y nada si no hay', () => {
    const stored = { type: 'expense', accountId: CLOSED, subaccountId: 3, accountName: 'Cerrada', subaccountName: 'Fondo' };
    const unknown = { type: 'expense', accountId: CLOSED, subaccountId: 3, accountName: null };

    expect(displayAccountName(stored, accounts)).toBe('Cerrada');
    expect(displaySubaccountName(stored, accounts)).toBe('Fondo');
    expect(displayAccountName(unknown, accounts)).toBe('');
    expect(displaySubaccountName(unknown, accounts)).toBe('');
  });

  it('si solo se borró la subcuenta muestra su nombre guardado', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 7, subaccountName: 'Borrada' };

    expect(displaySubaccountName(expense, accounts)).toBe('Borrada');
    expect(displaySubaccountName({ ...expense, subaccountName: undefined }, accounts)).toBe('');
  });

  it('sin subcuenta no muestra nombre de subcuenta', () => {
    expect(displaySubaccountName({ type: 'expense', accountId: 1, subaccountId: null }, accounts)).toBe('');
  });

  it('en una transferencia cada lado muestra su cuenta', () => {
    const transfer = {
      type: 'transfer', fromAccountId: CLOSED, fromSubaccountId: 3, toAccountId: 1, toSubaccountId: 1,
      fromAccountName: 'Cerrada', fromSubaccountName: 'Fondo', toAccountName: 'Nombre anterior',
    };

    expect(displayAccountName(transfer, accounts, FROM_SIDE)).toBe('Cerrada');
    expect(displaySubaccountName(transfer, accounts, FROM_SIDE)).toBe('Fondo');
    expect(displayAccountName(transfer, accounts, TO_SIDE)).toBe('Banco');
    expect(displaySubaccountName(transfer, accounts, TO_SIDE)).toBe('Ahorro');
  });

  it('funciona sin lista de cuentas', () => {
    expect(displayAccountName({ type: 'expense', accountId: 1, accountName: 'Cerrada' }, undefined)).toBe('Cerrada');
  });
});

describe('deletedSubaccountLabel', () => {
  it('una subdivisión borrada se muestra con su nombre guardado', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 5, subaccountName: 'Vieja' };
    const transfer = { type: 'transfer', fromAccountId: 2, toAccountId: 1, toSubaccountId: 5, toSubaccountName: 'Vieja' };

    expect(deletedSubaccountLabel(expense, 1, 5)).toBe('Vieja (eliminada)');
    expect(deletedSubaccountLabel(transfer, 1, 5)).toBe('Vieja (eliminada)');
  });

  it('sin nombre guardado, o si es de otra cuenta, se muestra como eliminada', () => {
    const expense = { type: 'expense', accountId: 1, subaccountId: 5, subaccountName: 'Vieja' };

    expect(deletedSubaccountLabel({ type: 'expense', accountId: 1, subaccountId: 5 }, 1, 5)).toBe('Subdivisión eliminada');
    expect(deletedSubaccountLabel(expense, 2, 5)).toBe('Subdivisión eliminada');
    expect(deletedSubaccountLabel(expense, 1, 6)).toBe('Subdivisión eliminada');
  });
});

describe('accountOptionLabel', () => {
  const expense = { type: 'expense', accountId: CLOSED, accountName: 'Cerrada' };

  it('una cuenta que existe se muestra con su nombre', () => {
    expect(accountOptionLabel(expense, accounts, 2)).toBe('Efectivo');
  });

  it('una cuenta borrada se muestra con su nombre guardado', () => {
    const transfer = { type: 'transfer', fromAccountId: 1, toAccountId: CLOSED, toAccountName: 'Cerrada' };

    expect(accountOptionLabel(expense, accounts, CLOSED)).toBe('Cerrada (eliminada)');
    expect(accountOptionLabel(transfer, accounts, CLOSED)).toBe('Cerrada (eliminada)');
  });

  it('una cuenta borrada sin nombre guardado se muestra como eliminada', () => {
    expect(accountOptionLabel({ type: 'expense', accountId: CLOSED }, accounts, CLOSED)).toBe('Cuenta eliminada');
    expect(accountOptionLabel(expense, accounts, OTHER_CLOSED)).toBe('Cuenta eliminada');
  });
});
