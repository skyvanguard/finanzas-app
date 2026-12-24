import { describe, it, expect } from 'vitest';
import {
  editProblem,
  editUpdates,
  fieldsAfterAccountChange,
  fieldsAfterFromAccountChange,
  fieldsAfterSubaccountChange,
  fieldsAfterToAccountChange,
  fieldsAfterTypeChange,
  initialEditFields,
  otherAccountId,
} from './transactionEdit';

const BANK = 1;
const WALLET = 2;
const CASH = 3;
const SAVINGS = 7;
const accounts = [
  { id: BANK, name: 'Banco', subaccounts: [{ id: SAVINGS, name: 'Ahorro' }] },
  { id: WALLET, name: 'Billetera' },
  { id: CASH, name: 'Efectivo' },
];
const categories = [
  { id: 10, name: 'Supermercado', type: 'expense' },
  { id: 20, name: 'Sueldo', type: 'income' },
];
const common = { amount: 50000, description: 'Prueba', date: '2026-12-24' };

// Gasto de la billetera (segunda cuenta de la lista) y uno del banco en "Ahorro".
const walletExpense = { id: 1, type: 'expense', amount: 50000, accountId: WALLET, categoryId: 10 };
const savingsExpense = { id: 2, type: 'expense', amount: 50000, accountId: BANK, subaccountId: SAVINGS, categoryId: 10 };
const cashIncome = { id: 3, type: 'income', amount: 50000, accountId: CASH, categoryId: 20 };
const transfer = { id: 4, type: 'transfer', amount: 50000, fromAccountId: CASH, toAccountId: BANK, toSubaccountId: SAVINGS };

const open = (transaction) => initialEditFields(transaction, accounts);
const changeType = (transaction, fields, newType) =>
  fieldsAfterTypeChange(fields, newType, { transaction, currencyAccounts: accounts, categories });
// Abre el movimiento y toca los tipos en ese orden, sin elegir nada más.
const tapTypes = (transaction, ...types) =>
  types.reduce((fields, type) => changeType(transaction, fields, type), open(transaction));
const saved = (transaction, fields) => editUpdates(fields, transaction, common);

describe('abrir el formulario', () => {
  it('un gasto abre con su cuenta, su subdivisión y su categoría', () => {
    expect(open(savingsExpense)).toMatchObject({ type: 'expense', accountId: BANK, subaccountId: SAVINGS, categoryId: 10 });
  });

  it('una transferencia abre con su origen y su destino', () => {
    expect(open(transfer)).toMatchObject({ type: 'transfer', fromAccountId: CASH, toAccountId: BANK });
  });

  it('otherAccountId da la primera cuenta distinta, o vacío si no hay', () => {
    expect(otherAccountId(accounts, BANK)).toBe(WALLET);
    expect(otherAccountId([accounts[0]], BANK)).toBe('');
  });
});

describe('tocar el tipo que ya está elegido', () => {
  it('no cambia nada: la subdivisión queda', () => {
    const fields = open(savingsExpense);

    expect(changeType(savingsExpense, fields, 'expense')).toBe(fields);
  });

  it('guardar después de tocarlo deja el gasto en la misma subdivisión', () => {
    const fields = changeType(savingsExpense, open(savingsExpense), 'expense');

    expect(editUpdates(fields, savingsExpense, common)).toMatchObject({ accountId: BANK, subaccountId: SAVINGS, categoryId: 10 });
  });
});

describe('entre gasto e ingreso', () => {
  it('la cuenta y la subdivisión se conservan', () => {
    const fields = changeType(savingsExpense, open(savingsExpense), 'income');

    expect(fields).toMatchObject({ type: 'income', accountId: BANK, subaccountId: SAVINGS });
  });

  it('la categoría de gasto se descarta al pasar a ingreso', () => {
    expect(changeType(savingsExpense, open(savingsExpense), 'income').categoryId).toBe('');
  });

  it('ir y volver no pierde la subdivisión', () => {
    const asIncome = changeType(savingsExpense, open(savingsExpense), 'income');

    expect(changeType(savingsExpense, asIncome, 'expense')).toMatchObject({ accountId: BANK, subaccountId: SAVINGS });
  });
});

describe('convertir un gasto o ingreso en transferencia', () => {
  it('un gasto sale de su propia cuenta, no de la primera de la lista', () => {
    const fields = changeType(walletExpense, open(walletExpense), 'transfer');

    expect(fields).toMatchObject({ type: 'transfer', fromAccountId: WALLET, toAccountId: BANK });
  });

  it('un ingreso entra a su propia cuenta', () => {
    const fields = changeType(cashIncome, open(cashIncome), 'transfer');

    expect(fields).toMatchObject({ fromAccountId: BANK, toAccountId: CASH });
  });

  it('con una sola cuenta el otro lado queda vacío', () => {
    const onlyWallet = [accounts[1]];
    const fields = fieldsAfterTypeChange(initialEditFields(walletExpense, onlyWallet), 'transfer', {
      transaction: walletExpense,
      currencyAccounts: onlyWallet,
      categories,
    });

    expect(fields).toMatchObject({ fromAccountId: WALLET, toAccountId: '' });
  });

  it('el gasto de una subdivisión sale de esa subdivisión', () => {
    const fields = changeType(savingsExpense, open(savingsExpense), 'transfer');

    expect(editUpdates(fields, savingsExpense, common)).toMatchObject({
      type: 'transfer',
      fromAccountId: BANK,
      fromSubaccountId: SAVINGS,
      toAccountId: WALLET,
      toSubaccountId: null,
      accountId: null,
      subaccountId: null,
      categoryId: null,
    });
  });

  it('si después se elige otro origen, la subdivisión no lo sigue', () => {
    const asTransfer = changeType(savingsExpense, open(savingsExpense), 'transfer');
    const fields = fieldsAfterFromAccountChange(asTransfer, String(CASH), accounts);

    expect(editUpdates(fields, savingsExpense, common)).toMatchObject({ fromAccountId: CASH, fromSubaccountId: null });
  });

  it('volver a gasto recupera la cuenta y la subdivisión', () => {
    const asTransfer = changeType(savingsExpense, open(savingsExpense), 'transfer');

    expect(changeType(savingsExpense, asTransfer, 'expense')).toMatchObject({ accountId: BANK, subaccountId: SAVINGS });
  });
});

describe('convertir una transferencia en gasto o ingreso', () => {
  it('como gasto sale de la cuenta de origen', () => {
    expect(changeType(transfer, open(transfer), 'expense')).toMatchObject({ type: 'expense', accountId: CASH, subaccountId: '' });
  });

  it('como ingreso entra a la cuenta de destino, con la subdivisión que tenía', () => {
    const fields = changeType(transfer, open(transfer), 'income');

    expect(fields).toMatchObject({ type: 'income', accountId: BANK, subaccountId: SAVINGS });
    expect(editUpdates(fields, transfer, common)).toMatchObject({
      accountId: BANK,
      subaccountId: SAVINGS,
      fromAccountId: null,
      toAccountId: null,
      fromSubaccountId: null,
      toSubaccountId: null,
    });
  });
});

describe('pasar por varios tipos sin elegir ninguna cuenta', () => {
  it('gasto -> transferencia -> ingreso: sigue en su cuenta y su subdivisión, no en la que se propuso sola', () => {
    const fields = tapTypes(savingsExpense, 'transfer', 'income');

    expect(saved(savingsExpense, fields)).toMatchObject({ type: 'income', accountId: BANK, subaccountId: SAVINGS });
  });

  it('ingreso -> transferencia -> gasto: sigue en su cuenta', () => {
    const fields = tapTypes(cashIncome, 'transfer', 'expense');

    expect(saved(cashIncome, fields)).toMatchObject({ type: 'expense', accountId: CASH });
  });

  it('gasto -> ingreso -> transferencia: entra a su cuenta, en su subdivisión', () => {
    const fields = tapTypes(savingsExpense, 'income', 'transfer');

    expect(saved(savingsExpense, fields)).toMatchObject({
      fromAccountId: WALLET,
      fromSubaccountId: null,
      toAccountId: BANK,
      toSubaccountId: SAVINGS,
    });
  });

  it('transferencia -> gasto -> ingreso -> transferencia: queda igual, sin invertir el sentido', () => {
    const fields = tapTypes(transfer, 'expense', 'income', 'transfer');

    expect(saved(transfer, fields)).toMatchObject({
      fromAccountId: CASH,
      fromSubaccountId: null,
      toAccountId: BANK,
      toSubaccountId: SAVINGS,
    });
  });

  it('una transferencia vista como gasto y después como ingreso toma el lado que corresponde a cada uno', () => {
    expect(tapTypes(transfer, 'expense')).toMatchObject({ accountId: CASH, subaccountId: '' });
    expect(tapTypes(transfer, 'expense', 'income')).toMatchObject({ accountId: BANK, subaccountId: SAVINGS });
    expect(tapTypes(transfer, 'income', 'expense')).toMatchObject({ accountId: CASH, subaccountId: '' });
  });

  it('gasto -> transferencia -> gasto conserva la categoría', () => {
    expect(tapTypes(savingsExpense, 'transfer', 'expense').categoryId).toBe(10);
  });

  it('con una sola cuenta en la moneda, gasto -> transferencia -> ingreso no pierde la cuenta', () => {
    const onlyWallet = [accounts[1]];
    const context = { transaction: walletExpense, currencyAccounts: onlyWallet, categories };
    const asTransfer = fieldsAfterTypeChange(initialEditFields(walletExpense, onlyWallet), 'transfer', context);
    const asIncome = fieldsAfterTypeChange(asTransfer, 'income', context);

    expect(saved(walletExpense, asIncome)).toMatchObject({ type: 'income', accountId: WALLET });
  });
});

describe('elegir una cuenta y después cambiar de tipo', () => {
  it('el destino elegido en la transferencia es la cuenta del ingreso', () => {
    const asTransfer = fieldsAfterToAccountChange(tapTypes(savingsExpense, 'transfer'), String(CASH));

    expect(changeType(savingsExpense, asTransfer, 'income')).toMatchObject({ accountId: String(CASH), subaccountId: '' });
  });

  it('y como gasto sigue saliendo de su cuenta y su subdivisión', () => {
    const asTransfer = fieldsAfterToAccountChange(tapTypes(savingsExpense, 'transfer'), String(CASH));

    expect(saved(savingsExpense, changeType(savingsExpense, asTransfer, 'expense'))).toMatchObject({
      accountId: BANK,
      subaccountId: SAVINGS,
    });
  });

  it('cambiar solo el destino no saca al origen de su subdivisión', () => {
    const fields = fieldsAfterToAccountChange(tapTypes(savingsExpense, 'transfer'), String(CASH));

    expect(saved(savingsExpense, fields)).toMatchObject({
      fromAccountId: BANK,
      fromSubaccountId: SAVINGS,
      toAccountId: CASH,
      toSubaccountId: null,
    });
  });

  it('la cuenta elegida para el gasto es el origen al pasarlo a transferencia', () => {
    const asExpense = fieldsAfterAccountChange(tapTypes(transfer, 'expense'), String(WALLET));

    expect(saved(transfer, changeType(transfer, asExpense, 'transfer'))).toMatchObject({
      fromAccountId: WALLET,
      fromSubaccountId: null,
      toAccountId: BANK,
      toSubaccountId: SAVINGS,
    });
  });

  it('la subdivisión elegida para el ingreso se conserva al pasarlo a gasto', () => {
    const bankIncome = { id: 5, type: 'income', amount: 50000, accountId: BANK, categoryId: 20 };
    const withSubaccount = fieldsAfterSubaccountChange(open(bankIncome), String(SAVINGS));

    expect(saved(bankIncome, changeType(bankIncome, withSubaccount, 'expense'))).toMatchObject({
      accountId: BANK,
      subaccountId: SAVINGS,
    });
  });
});

describe('lo que falta para guardar', () => {
  it('nada, si el movimiento tiene sus cuentas', () => {
    expect(editProblem(open(walletExpense))).toBeNull();
    expect(editProblem(open(transfer))).toBeNull();
  });

  it('un ingreso o gasto necesita una cuenta', () => {
    expect(editProblem({ ...open(walletExpense), accountId: '' })).toBe('Elige una cuenta');
  });

  it('una transferencia necesita dos cuentas', () => {
    const onlyWallet = [accounts[1]];
    const fields = fieldsAfterTypeChange(initialEditFields(walletExpense, onlyWallet), 'transfer', {
      transaction: walletExpense,
      currencyAccounts: onlyWallet,
      categories,
    });

    expect(editProblem(fields)).toBe('Se necesitan dos cuentas de la misma moneda para transferir');
  });

  it('y que sean distintas', () => {
    expect(editProblem({ ...open(transfer), toAccountId: String(CASH) })).toBe('Las cuentas deben ser diferentes');
  });
});

describe('editar una transferencia', () => {
  it('sin cambiar las cuentas conserva las subdivisiones de cada lado', () => {
    expect(editUpdates(open(transfer), transfer, common)).toMatchObject({
      fromAccountId: CASH,
      fromSubaccountId: null,
      toAccountId: BANK,
      toSubaccountId: SAVINGS,
    });
  });

  it('si el destino cambia de cuenta, su subdivisión se descarta', () => {
    const fields = fieldsAfterToAccountChange(open(transfer), String(WALLET));

    expect(editUpdates(fields, transfer, common)).toMatchObject({ toAccountId: WALLET, toSubaccountId: null });
  });

  it('si el origen nuevo es el destino, el destino pasa a otra cuenta', () => {
    const fields = fieldsAfterFromAccountChange(open(transfer), String(BANK), accounts);

    expect(fields).toMatchObject({ fromAccountId: String(BANK), toAccountId: WALLET });
  });
});

describe('elegir otra cuenta en un gasto', () => {
  it('descarta la subdivisión, que era de la cuenta anterior', () => {
    expect(fieldsAfterAccountChange(open(savingsExpense), String(WALLET))).toMatchObject({ accountId: String(WALLET), subaccountId: '' });
  });
});

describe('lo que se guarda', () => {
  it('un gasto lleva monto, fecha y descripción, y los campos de transferencia en null', () => {
    expect(editUpdates(open(walletExpense), walletExpense, common)).toEqual({
      ...common,
      type: 'expense',
      categoryId: 10,
      subaccountId: null,
      accountId: WALLET,
      fromAccountId: null,
      toAccountId: null,
      fromSubaccountId: null,
      toSubaccountId: null,
    });
  });

  it('no cambia los campos que recibe', () => {
    const fields = open(savingsExpense);
    const copy = { ...fields };

    changeType(savingsExpense, fields, 'transfer');
    editUpdates(fields, savingsExpense, common);

    expect(fields).toEqual(copy);
  });
});
