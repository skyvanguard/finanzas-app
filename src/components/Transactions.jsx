import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  PenLine,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { deleteTransaction, getTransactions, updateTransaction } from '../db/database';
import {
  FROM_SIDE,
  TO_SIDE,
  accountOptionLabel,
  deletedSubaccountLabel,
  displayAccountName,
  displaySubaccountName,
} from '../domain/accountNames';
import { userMessage } from '../domain/errors';
import { isLoanPayment } from '../domain/loanSchedule';
import { isMonthlyPaymentMovement } from '../domain/monthlyPayments';
import { formatMonthLong } from '../ui/dateLabels';
import { isPasteEvent } from '../ui/pasteEvent';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import {
  editProblem,
  editUpdates,
  fieldsAfterAccountChange,
  fieldsAfterFromAccountChange,
  fieldsAfterSubaccountChange,
  fieldsAfterToAccountChange,
  fieldsAfterTypeChange,
  initialEditFields,
} from '../ui/transactionEdit';
import {
  DEFAULT_CURRENCY,
  amountInputMode,
  amountToInput,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
  formatListAmount,
  parseAmountInput,
} from '../domain/money';
import { getCategoryById, groupByDate } from '../utils/dataHelpers';
import { FormModal } from './FormModal';
import { typeIconBackground, typeTextClass } from '../ui/typeStyles';

// Movimientos del mes de `date`, del más reciente al más antiguo.
const fetchMonthTransactions = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return getTransactions({ startDate: `${year}-${month}-01`, endDate: `${year}-${month}-31` });
};

// Pregunta antes de borrar un movimiento. Borrar el pago de una cuota la devuelve
// al préstamo, y borrar el movimiento de un pago del mes lo deja pendiente.
const deleteQuestion = (transaction) => {
  if (isLoanPayment(transaction)) return '¿Eliminar este pago? La cuota volverá a quedar pendiente en el préstamo.';
  if (isMonthlyPaymentMovement(transaction)) {
    return '¿Eliminar este movimiento? El pago volverá a quedar pendiente en la lista de pagos del mes.';
  }
  return '¿Eliminar esta transacción?';
};

// Día 1 del mes de `date` corrido `delta` meses. Se navega siempre desde el día 1:
// desde el 31, `setMonth` salta meses cortos (31 de enero + 1 mes = marzo).
const firstOfMonth = (date, delta = 0) => new Date(date.getFullYear(), date.getMonth() + delta, 1);

// Qué total suma cada tipo de movimiento; los demás tipos no se suman.
const TOTAL_KEY_BY_TYPE = { income: 'income', expense: 'expense', transfer: 'transfers' };
const EMPTY_TOTALS = { income: 0, expense: 0, transfers: 0 };

// Columnas del resumen del mes.
const SUMMARY_COLUMNS = [
  { key: 'income', label: 'Ingresos', className: 'text-income font-bold text-xs' },
  { key: 'expense', label: 'Gastos', className: 'text-expense font-bold text-xs' },
  { key: 'transfers', label: 'Transf.', className: 'text-transfer font-bold text-xs' },
];

// Totales del mes por moneda: { PYG: { income, expense, transfers }, USD: {...} }.
// Nunca se suman montos de monedas distintas. Los guaraníes siempre están; otra
// moneda, solo si el mes tiene movimientos sumables en ella.
const monthTotalsByCurrency = (transactions) =>
  transactions.reduce(
    (totals, transaction) => {
      if (!Object.hasOwn(TOTAL_KEY_BY_TYPE, transaction.type)) return totals;
      const key = TOTAL_KEY_BY_TYPE[transaction.type];
      const currency = currencyOf(transaction);
      const current = totals[currency] || EMPTY_TOTALS;
      return { ...totals, [currency]: { ...current, [key]: current[key] + (Number(transaction.amount) || 0) } };
    },
    { [DEFAULT_CURRENCY]: EMPTY_TOTALS },
  );

// Lista de movimientos de un mes, agrupados por día, con filtro por tipo,
// navegación entre meses, edición y borrado.
export default function Transactions({ accounts, categories, transactions: appTransactions, onRefresh, showBalance, toggleBalance }) {
  const [transactions, setTransactions] = useState([]);
  const [currentDate, setCurrentDate] = useState(() => firstOfMonth(new Date()));
  const [filter, setFilter] = useState('all');
  const [editingTransaction, setEditingTransaction] = useState(null);
  // "noviembre de 2026" -> "Noviembre de 2026" (CSS capitalize pondría "De").
  const monthName = currentDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  const monthLabel = monthName.charAt(0).toUpperCase() + monthName.slice(1);

  // Recarga al cambiar de mes y cuando cambian los datos de la app (después de
  // agregar, editar o borrar, que llaman a onRefresh). Si el mes cambia antes
  // de que llegue la respuesta, la respuesta vieja se descarta.
  useEffect(() => {
    let isCurrent = true;
    fetchMonthTransactions(currentDate)
      .then((monthTransactions) => {
        if (isCurrent) setTransactions(monthTransactions);
      })
      .catch((error) => console.error('Error al cargar movimientos:', error));
    return () => {
      isCurrent = false;
    };
  }, [currentDate, appTransactions]);

  const groupedTransactions = useMemo(() => {
    const filtered = filter === 'all' ? transactions : transactions.filter((transaction) => transaction.type === filter);
    return groupByDate(filtered);
  }, [transactions, filter]);

  const sortedDates = Object.keys(groupedTransactions).sort((a, b) => new Date(b) - new Date(a));

  // Borrar el pago de una cuota la devuelve al préstamo, y borrar el movimiento
  // de un pago del mes lo deja pendiente en la lista: se avisa antes.
  const handleDelete = async (id) => {
    const transaction = transactions.find((item) => item.id === id);
    const question = deleteQuestion(transaction);
    if (!(await confirmDialog(question, { confirmLabel: 'Eliminar', isDanger: true }))) return;
    try {
      await deleteTransaction(id);
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error al eliminar el movimiento:', error);
      alertDialog(userMessage(error, 'Error al eliminar'));
    }
  };

  const changeMonth = (delta) => {
    setCurrentDate(firstOfMonth(currentDate, delta));
  };

  // Totales del mes completo por moneda (no dependen del filtro activo). Con el saldo
  // oculto se muestra una sola línea, para no revelar qué monedas tiene el mes.
  const currencyTotals = useMemo(() => Object.entries(monthTotalsByCurrency(transactions)), [transactions]);
  const visibleTotals = showBalance ? currencyTotals : currencyTotals.slice(0, 1);

  // Encabezado de cada grupo: "Hoy", "Ayer" o el día de la semana con fecha.
  const formatDateHeader = (dateString) => {
    const date = new Date(dateString + 'T12:00:00');
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return 'Hoy';
    if (date.toDateString() === yesterday.toDateString()) return 'Ayer';
    return date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
  };

  const getTypeIcon = (type) => {
    switch (type) {
      case 'income':
        return <TrendingUp size={18} className="text-income" />;
      case 'expense':
        return <TrendingDown size={18} className="text-expense" />;
      case 'transfer':
        return <ArrowLeftRight size={18} className="text-transfer" />;
      default:
        return null;
    }
  };

  const handleEdit = (transaction) => {
    setEditingTransaction(transaction);
  };

  const handleSaveEdit = async (updates) => {
    await updateTransaction(editingTransaction.id, updates);
    setEditingTransaction(null);
    if (onRefresh) onRefresh();
  };

  return (
    <div className="space-y-4 fade-in-up" style={{ paddingBottom: '120px' }}>
      <div className="flex items-center justify-between pt-2">
        <button onClick={() => changeMonth(-1)} className="p-3 text-muted bg-[#1a1a1a] rounded-xl">
          <ChevronLeft size={20} />
        </button>
        <div className="text-center">
          <p className="text-white text-lg font-semibold">{monthLabel}</p>
          <p className="text-backdrop text-xs">{transactions.length} movimientos</p>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={toggleBalance} className="icon-over-wallpaper p-3 text-backdrop">
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
          <button onClick={() => changeMonth(1)} className="p-3 text-muted bg-[#1a1a1a] rounded-xl">
            <ChevronRight size={20} />
          </button>
        </div>
      </div>

      <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
        <div className="flex gap-1.5 p-2">
          {SUMMARY_COLUMNS.map((column) => (
            <div key={column.key} className="flex-1 p-2 text-center">
              {visibleTotals.map(([currency, totals]) => (
                <p key={currency} className={column.className}>
                  {showBalance ? formatListAmount(totals[column.key], currency) : '••••'}
                </p>
              ))}
              <p className="text-muted text-[10px]">{column.label}</p>
            </div>
          ))}
        </div>
        <div className="flex gap-1 p-1">
          {[
            { id: 'all', label: 'Todos' },
            { id: 'expense', label: 'Gastos' },
            { id: 'income', label: 'Ingresos' },
            { id: 'transfer', label: 'Transf.' },
          ].map((option) => (
            <button
              key={option.id}
              onClick={() => setFilter(option.id)}
              className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${filter === option.id ? 'bg-primary text-white' : 'text-muted'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {sortedDates.length === 0 ? (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <Calendar size={40} className="text-faint mx-auto mb-3" />
          <p className="text-muted">Sin movimientos este mes</p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedDates.map((date) => (
            <div key={date}>
              <div className="flex items-center justify-between mb-2 px-1">
                <p className="text-white text-xs uppercase tracking-wider capitalize font-semibold">
                  {formatDateHeader(date)}
                </p>
                <p className="text-backdrop text-xs">{groupedTransactions[date].length} mov.</p>
              </div>
              <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
                {groupedTransactions[date].map((transaction) => {
                  const category = getCategoryById(categories, transaction.categoryId);
                  const isTransfer = transaction.type === 'transfer';
                  // Nombres actuales; si la cuenta o la subcuenta se borró, los guardados en el movimiento.
                  const subaccountName = displaySubaccountName(transaction, accounts);
                  return (
                    <div key={transaction.id} className="p-3">
                      <div className="flex items-start gap-3">
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                          style={{ background: typeIconBackground(transaction.type) }}
                        >
                          {getTypeIcon(transaction.type)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-sm font-medium truncate pr-1">
                            {transaction.description ||
                              category?.name ||
                              (isTransfer ? 'Transferencia' : 'Sin descripción')}
                          </p>
                          <p className="text-faint text-xs truncate">
                            {isTransfer ? (
                              <>
                                {displayAccountName(transaction, accounts, FROM_SIDE)} → {displayAccountName(transaction, accounts, TO_SIDE)}
                              </>
                            ) : (
                              <>
                                {displayAccountName(transaction, accounts)}
                                {subaccountName && ` › ${subaccountName}`}
                                {category && ` • ${category.name}`}
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex flex-col items-end shrink-0">
                          <p className={`font-semibold text-sm ${typeTextClass(transaction.type)}`}>
                            {showBalance
                              ? `${transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '-' : ''}${formatListAmount(transaction.amount, currencyOf(transaction))}`
                              : '••••'}
                          </p>
                          <div className="flex items-center gap-0.5 mt-0.5">
                            <button
                              onClick={() => handleEdit(transaction)}
                              className="p-1 text-primary/70 active:text-primary"
                            >
                              <PenLine size={14} />
                            </button>
                            <button
                              onClick={() => handleDelete(transaction.id)}
                              className="p-1 text-[#ff6b6b]/70 active:text-[#ff6b6b]"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {editingTransaction && (
        <EditTransactionModal
          transaction={editingTransaction}
          accounts={accounts}
          categories={categories}
          onClose={() => setEditingTransaction(null)}
          onSave={handleSaveEdit}
        />
      )}
    </div>
  );
}

// Opción deshabilitada para la cuenta actual cuando no está entre las opciones
// (casi siempre porque se borró): así el select muestra la cuenta real del
// movimiento y no la primera de la lista. Si no se toca, se guarda esa misma cuenta.
// Una cuenta borrada se muestra con el nombre guardado en el movimiento:
// "Nombre (eliminada)", o "Cuenta eliminada" si no hay nombre guardado.
function CurrentAccountOption({ transaction, accounts, options, value }) {
  const id = Number(value);
  if (!value || options.some((account) => account.id === id)) return null;
  return (
    <option value={value} disabled>
      {accountOptionLabel(transaction, accounts, id)}
    </option>
  );
}

// Opción para la subdivisión elegida cuando ya no existe en la cuenta: sin ella el
// selector mostraría "General" mientras el movimiento sigue en la subdivisión
// borrada, y no se podría pasar a "General" de verdad.
function CurrentSubaccountOption({ transaction, accountId, subaccounts, value }) {
  const id = Number(value);
  if (!value || subaccounts.some((sub) => sub.id === id)) return null;
  return <option value={value}>{deletedSubaccountLabel(transaction, Number(accountId), id)}</option>;
}

// Modal "Editar movimiento": arma el objeto de cambios y lo entrega a `onSave`.
// La moneda del movimiento no cambia: el monto se escribe en esa moneda y solo se
// ofrecen cuentas de esa moneda (nunca se convierte entre monedas). Qué cuenta y
// qué subdivisión quedan elegidas en cada cambio lo decide `ui/transactionEdit.js`.
function EditTransactionModal({ transaction, accounts, categories, onClose, onSave }) {
  const currency = currencyOf(transaction);
  const currencyAccounts = useMemo(
    () => accounts.filter((account) => currencyOf(account) === currency),
    [accounts, currency],
  );
  const [fields, setFields] = useState(() => initialEditFields(transaction, currencyAccounts));
  const { type, accountId, subaccountId, fromAccountId, toAccountId, categoryId } = fields;
  const [amount, setAmount] = useState(amountToInput(transaction.amount, currency));
  // Un monto de 0 ("0", "0,00") no se guarda.
  const hasAmount = parseAmountInput(amount, currency) > 0;
  const [description, setDescription] = useState(transaction.description || '');
  const [date, setDate] = useState(transaction.date || '');
  const [saving, setSaving] = useState(false);
  // El pago de una cuota sigue siendo un gasto de su préstamo: no cambia de tipo.
  const isPaymentOfLoan = isLoanPayment(transaction);
  const isPaymentOfMonth = isMonthlyPaymentMovement(transaction);

  const filteredCategories = categories.filter((category) => category.type === type);
  const isTransfer = type === 'transfer';
  const selectedAccount = useMemo(
    () => currencyAccounts.find((account) => account.id === Number(accountId)),
    [currencyAccounts, accountId],
  );
  const subaccounts = selectedAccount?.subaccounts || [];
  // El destino de una transferencia nunca puede ser el origen.
  const toAccountOptions = currencyAccounts.filter((account) => account.id !== Number(fromAccountId));

  const handleTypeChange = (newType) =>
    setFields((current) => fieldsAfterTypeChange(current, newType, { transaction, currencyAccounts, categories }));

  const handleAccountChange = (value) => setFields((current) => fieldsAfterAccountChange(current, value));

  const handleSubaccountChange = (value) => setFields((current) => fieldsAfterSubaccountChange(current, value));

  const handleFromAccountChange = (value) =>
    setFields((current) => fieldsAfterFromAccountChange(current, value, currencyAccounts));

  const handleToAccountChange = (value) => setFields((current) => fieldsAfterToAccountChange(current, value));

  const handleCategoryChange = (value) => setFields((current) => ({ ...current, categoryId: value }));

  const buildUpdates = () =>
    editUpdates(fields, transaction, { amount: parseAmountInput(amount, currency), description, date });

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Sin fecha el movimiento no aparecería en ningún mes, aunque su plata ya se movió.
    if (!hasAmount || !date) return;

    const problem = editProblem(fields);
    if (problem) {
      alertDialog(problem);
      return;
    }

    setSaving(true);
    try {
      await onSave(buildUpdates());
    } catch (error) {
      console.error('Error al guardar el movimiento:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal isOpen onClose={onClose} title="Editar movimiento">
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-4">
        {isPaymentOfLoan ? (
          <p className="bg-[#262626] rounded-xl px-4 py-3 text-soft text-sm">
            Pago de una cuota de préstamo. Si lo eliminas, la cuota vuelve a quedar pendiente.
          </p>
        ) : (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleTypeChange('expense')}
              aria-pressed={type === 'expense'}
              className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'expense' ? 'bg-expense text-white' : 'bg-[#262626] text-muted'}`}
            >
              <TrendingDown size={18} />
              Gasto
            </button>
            {/* El movimiento de un pago del mes puede ser un gasto o una transferencia, no un ingreso. */}
            {!isPaymentOfMonth && (
              <button
                type="button"
                onClick={() => handleTypeChange('income')}
                aria-pressed={type === 'income'}
                className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'income' ? 'bg-income text-white' : 'bg-[#262626] text-muted'}`}
              >
                <TrendingUp size={18} />
                Ingreso
              </button>
            )}
            <button
              type="button"
              onClick={() => handleTypeChange('transfer')}
              aria-pressed={type === 'transfer'}
              className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'transfer' ? 'bg-transfer text-white' : 'bg-[#262626] text-muted'}`}
            >
              <ArrowLeftRight size={18} />
              Transf.
            </button>
          </div>
        )}
        {isPaymentOfMonth && (
          <p className="bg-[#262626] rounded-xl px-4 py-3 text-soft text-sm">
            Registra un pago de {formatMonthLong(transaction.paymentMonth)} en la lista de pagos del mes. Si lo
            eliminas, ese pago vuelve a quedar pendiente.
          </p>
        )}

        <div>
          <label className="text-muted text-sm mb-2 block">Monto</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={amount}
              onChange={(e) => setAmount(formatAmountInput(e.target.value, currency, { previous: amount, isPaste: isPasteEvent(e) }))}
              className="w-full bg-[#262626] rounded-xl px-4 py-3 text-xl font-bold text-center text-white"
              required
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted">{currencyUnit(currency)}</span>
          </div>
        </div>

        {isTransfer ? (
          <>
            <div>
              <label className="text-muted text-sm mb-2 block">Desde</label>
              <select
                value={fromAccountId}
                onChange={(e) => handleFromAccountChange(e.target.value)}
                className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
              >
                <CurrentAccountOption transaction={transaction} accounts={accounts} options={currencyAccounts} value={fromAccountId} />
                {currencyAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-muted text-sm mb-2 block">Hacia</label>
              <select
                value={toAccountId}
                onChange={(e) => handleToAccountChange(e.target.value)}
                className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
              >
                <CurrentAccountOption transaction={transaction} accounts={accounts} options={toAccountOptions} value={toAccountId} />
                {toAccountOptions.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <>
            <div>
              <label className="text-muted text-sm mb-2 block">Cuenta</label>
              <select
                value={accountId}
                onChange={(e) => handleAccountChange(e.target.value)}
                className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
              >
                <CurrentAccountOption transaction={transaction} accounts={accounts} options={currencyAccounts} value={accountId} />
                {currencyAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </div>
            {subaccounts.length > 0 && (
              <div>
                <label className="text-muted text-sm mb-2 block">Subdivisión</label>
                <select
                  value={subaccountId}
                  onChange={(e) => handleSubaccountChange(e.target.value)}
                  className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
                >
                  <option value="">General (sin subdivisión)</option>
                  <CurrentSubaccountOption
                    transaction={transaction}
                    accountId={accountId}
                    subaccounts={subaccounts}
                    value={subaccountId}
                  />
                  {subaccounts.map((sub) => (
                    <option key={sub.id} value={sub.id}>
                      {sub.name} ({formatAmount(sub.allocated, currency)} {currencyUnit(currency)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </>
        )}

        {!isTransfer && (
          <div>
            <label className="text-muted text-sm mb-2 block">Categoría</label>
            <select
              value={categoryId}
              onChange={(e) => handleCategoryChange(e.target.value)}
              className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
            >
              <option value="">Sin categoría</option>
              {filteredCategories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="text-muted text-sm mb-2 block">Descripción</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white"
          />
        </div>

        <div>
          <label className="text-muted text-sm mb-2 block">Fecha</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white"
            required
          />
        </div>

        <div className="flex gap-3 pt-4 pb-6">
          <button type="button" onClick={onClose} className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving || !hasAmount || !date}
            className={`flex-1 py-4 rounded-xl font-semibold text-white disabled:opacity-50 ${type === 'expense' ? 'bg-expense' : type === 'income' ? 'bg-income' : 'bg-transfer'}`}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
