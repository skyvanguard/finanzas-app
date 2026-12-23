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
  displayAccountName,
  displaySubaccountName,
} from '../domain/accountNames';
import { userMessage } from '../domain/errors';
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

// Movimientos del mes de `date`, del más reciente al más antiguo.
const fetchMonthTransactions = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return getTransactions({ startDate: `${year}-${month}-01`, endDate: `${year}-${month}-31` });
};

// Día 1 del mes de `date` corrido `delta` meses. Se navega siempre desde el día 1:
// desde el 31, `setMonth` salta meses cortos (31 de enero + 1 mes = marzo).
const firstOfMonth = (date, delta = 0) => new Date(date.getFullYear(), date.getMonth() + delta, 1);

// Qué total suma cada tipo de movimiento; los demás tipos no se suman.
const TOTAL_KEY_BY_TYPE = { income: 'income', expense: 'expense', transfer: 'transfers' };
const EMPTY_TOTALS = { income: 0, expense: 0, transfers: 0 };

// Columnas del resumen del mes.
const SUMMARY_COLUMNS = [
  { key: 'income', label: 'Ingresos', className: 'text-[#00d09c] font-bold text-xs' },
  { key: 'expense', label: 'Gastos', className: 'text-[#ff6b6b] font-bold text-xs' },
  { key: 'transfers', label: 'Transf.', className: 'text-[#8b5cf6] font-bold text-xs' },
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

  const handleDelete = async (id) => {
    if (!confirm('¿Eliminar esta transacción?')) return;
    try {
      await deleteTransaction(id);
      if (onRefresh) onRefresh();
    } catch (error) {
      console.error('Error al eliminar el movimiento:', error);
      alert(userMessage(error, 'Error al eliminar'));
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
        return <TrendingUp size={18} className="text-[#00d09c]" />;
      case 'expense':
        return <TrendingDown size={18} className="text-[#ff6b6b]" />;
      case 'transfer':
        return <ArrowLeftRight size={18} className="text-[#8b5cf6]" />;
      default:
        return null;
    }
  };

  const getTypeBackground = (type) => {
    switch (type) {
      case 'income':
        return '#00d09c15';
      case 'expense':
        return '#ff6b6b15';
      case 'transfer':
        return '#8b5cf615';
      default:
        return '#26262615';
    }
  };

  const getTypeColor = (type) => {
    switch (type) {
      case 'income':
        return 'text-[#00d09c]';
      case 'expense':
        return 'text-[#ff6b6b]';
      case 'transfer':
        return 'text-[#8b5cf6]';
      default:
        return 'text-white';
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
        <button onClick={() => changeMonth(-1)} className="p-3 text-[#666] bg-[#1a1a1a] rounded-xl">
          <ChevronLeft size={20} />
        </button>
        <div className="text-center">
          <p className="text-white text-lg font-semibold">{monthLabel}</p>
          <p className="text-white/60 text-xs">{transactions.length} movimientos</p>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={toggleBalance} className="p-3 text-[#666]">
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
          <button onClick={() => changeMonth(1)} className="p-3 text-[#666] bg-[#1a1a1a] rounded-xl">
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
              <p className="text-white/60 text-[10px]">{column.label}</p>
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
              className={`flex-1 py-2 rounded-lg text-xs font-medium transition-all ${filter === option.id ? 'bg-[#8b5cf6] text-white' : 'text-[#666]'}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {sortedDates.length === 0 ? (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <Calendar size={40} className="text-[#333] mx-auto mb-3" />
          <p className="text-[#666]">Sin movimientos este mes</p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedDates.map((date) => (
            <div key={date}>
              <div className="flex items-center justify-between mb-2 px-1">
                <p className="text-white text-xs uppercase tracking-wider capitalize font-semibold">
                  {formatDateHeader(date)}
                </p>
                <p className="text-white/60 text-xs">{groupedTransactions[date].length} mov.</p>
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
                          style={{ background: getTypeBackground(transaction.type) }}
                        >
                          {getTypeIcon(transaction.type)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-white text-sm font-medium truncate pr-1">
                            {transaction.description ||
                              category?.name ||
                              (isTransfer ? 'Transferencia' : 'Sin descripción')}
                          </p>
                          <p className="text-[#555] text-xs truncate">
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
                          <p className={`font-semibold text-sm ${getTypeColor(transaction.type)}`}>
                            {showBalance
                              ? `${transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '-' : ''}${formatListAmount(transaction.amount, currencyOf(transaction))}`
                              : '••••'}
                          </p>
                          <div className="flex items-center gap-0.5 mt-0.5">
                            <button
                              onClick={() => handleEdit(transaction)}
                              className="p-1 text-[#8b5cf6]/70 active:text-[#8b5cf6]"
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

// Subdivisión de un lado de la transferencia (no se edita en este modal): se
// conserva solo si la cuenta de ese lado no cambió, porque los ids de subdivisión
// son de cada cuenta.
const keptSubaccount = (originalAccountId, originalSubaccountId, newAccountId) =>
  originalAccountId === newAccountId ? (originalSubaccountId ?? null) : null;

// Modal "Editar movimiento": arma el objeto de cambios y lo entrega a `onSave`.
// La moneda del movimiento no cambia: el monto se escribe en esa moneda y solo se
// ofrecen cuentas de esa moneda (nunca se convierte entre monedas).
function EditTransactionModal({ transaction, accounts, categories, onClose, onSave }) {
  const currency = currencyOf(transaction);
  const currencyAccounts = useMemo(
    () => accounts.filter((account) => currencyOf(account) === currency),
    [accounts, currency],
  );
  const [type, setType] = useState(transaction.type);
  const [amount, setAmount] = useState(amountToInput(transaction.amount, currency));
  // Un monto de 0 ("0", "0,00") no se guarda.
  const hasAmount = parseAmountInput(amount, currency) > 0;
  const [description, setDescription] = useState(transaction.description || '');
  const [accountId, setAccountId] = useState(transaction.accountId || currencyAccounts[0]?.id);
  const initialFromAccountId = transaction.fromAccountId || currencyAccounts[0]?.id;
  const [fromAccountId, setFromAccountId] = useState(initialFromAccountId);
  // Por defecto el destino es otra cuenta de la moneda; vacío si no hay otra.
  const [toAccountId, setToAccountId] = useState(
    () => transaction.toAccountId || currencyAccounts.find((account) => account.id !== initialFromAccountId)?.id || '',
  );
  const [categoryId, setCategoryId] = useState(transaction.categoryId || '');
  const [subaccountId, setSubaccountId] = useState(transaction.subaccountId || '');
  const [date, setDate] = useState(transaction.date || '');
  const [saving, setSaving] = useState(false);

  const filteredCategories = categories.filter((category) => category.type === type);
  const isTransfer = type === 'transfer';
  const selectedAccount = useMemo(
    () => currencyAccounts.find((account) => account.id === Number(accountId)),
    [currencyAccounts, accountId],
  );
  const subaccounts = selectedAccount?.subaccounts || [];
  // El destino de una transferencia nunca puede ser el origen.
  const toAccountOptions = currencyAccounts.filter((account) => account.id !== Number(fromAccountId));

  // Cambia el tipo y descarta la subdivisión elegida. Una subdivisión que ya no se
  // puede volver a elegir (se borró, o se borró su cuenta) se conserva: es parte del
  // historial. La categoría se descarta si no es del tipo nuevo (las transferencias
  // no tienen categoría).
  const handleTypeChange = (newType) => {
    setType(newType);
    const isSubaccountSelectable = subaccounts.some((sub) => sub.id === Number(subaccountId));
    if (isSubaccountSelectable) setSubaccountId('');
    const category = categories.find((item) => item.id === Number(categoryId));
    if (category && category.type !== newType) setCategoryId('');
  };

  // Al cambiar de cuenta se descarta la subdivisión elegida.
  const handleAccountChange = (value) => {
    setAccountId(value);
    setSubaccountId('');
  };

  // Si el origen nuevo es la cuenta de destino, el destino pasa a la primera otra
  // cuenta de la moneda (o queda vacío si no hay otra).
  const handleFromAccountChange = (value) => {
    setFromAccountId(value);
    if (Number(value) !== Number(toAccountId)) return;
    setToAccountId(currencyAccounts.find((account) => account.id !== Number(value))?.id ?? '');
  };

  const buildUpdates = () => {
    const common = { type, amount: parseAmountInput(amount, currency), description, date };
    if (isTransfer) {
      const newFromAccountId = parseInt(fromAccountId);
      const newToAccountId = parseInt(toAccountId);
      return {
        ...common,
        categoryId: null,
        subaccountId: null,
        accountId: null,
        fromAccountId: newFromAccountId,
        toAccountId: newToAccountId,
        fromSubaccountId: keptSubaccount(transaction.fromAccountId, transaction.fromSubaccountId, newFromAccountId),
        toSubaccountId: keptSubaccount(transaction.toAccountId, transaction.toSubaccountId, newToAccountId),
      };
    }
    return {
      ...common,
      categoryId: categoryId ? parseInt(categoryId) : null,
      subaccountId: subaccountId ? Number(subaccountId) : null,
      accountId: parseInt(accountId),
      fromAccountId: null,
      toAccountId: null,
      fromSubaccountId: null,
      toSubaccountId: null,
    };
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    // Sin fecha el movimiento no aparecería en ningún mes, aunque su plata ya se movió.
    if (!hasAmount || !date) return;

    if (isTransfer && (!fromAccountId || !toAccountId)) {
      alert('Se necesitan dos cuentas de la misma moneda para transferir');
      return;
    }
    if (isTransfer && Number(fromAccountId) === Number(toAccountId)) {
      alert('Las cuentas deben ser diferentes');
      return;
    }

    setSaving(true);
    try {
      await onSave(buildUpdates());
    } catch (error) {
      console.error('Error al guardar el movimiento:', error);
      alert(userMessage(error, 'Error al guardar'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormModal isOpen onClose={onClose} title="Editar movimiento">
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-4">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleTypeChange('expense')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'expense' ? 'bg-[#ff6b6b] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <TrendingDown size={18} />
            Gasto
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('income')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'income' ? 'bg-[#00d09c] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <TrendingUp size={18} />
            Ingreso
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('transfer')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm ${type === 'transfer' ? 'bg-[#8b5cf6] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <ArrowLeftRight size={18} />
            Transf.
          </button>
        </div>

        <div>
          <label className="text-[#666] text-sm mb-2 block">Monto</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={formatAmountInput(amount, currency)}
              onChange={(e) => setAmount(formatAmountInput(e.target.value, currency))}
              className="w-full bg-[#262626] rounded-xl px-4 py-3 text-xl font-bold text-center text-white"
              required
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666]">{currencyUnit(currency)}</span>
          </div>
        </div>

        {isTransfer ? (
          <>
            <div>
              <label className="text-[#666] text-sm mb-2 block">Desde</label>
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
              <label className="text-[#666] text-sm mb-2 block">Hacia</label>
              <select
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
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
              <label className="text-[#666] text-sm mb-2 block">Cuenta</label>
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
                <label className="text-[#666] text-sm mb-2 block">Subdivisión</label>
                <select
                  value={subaccountId}
                  onChange={(e) => setSubaccountId(e.target.value)}
                  className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white appearance-none"
                >
                  <option value="">General (sin subdivisión)</option>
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
            <label className="text-[#666] text-sm mb-2 block">Categoría</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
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
          <label className="text-[#666] text-sm mb-2 block">Descripción</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white"
          />
        </div>

        <div>
          <label className="text-[#666] text-sm mb-2 block">Fecha</label>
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
            className={`flex-1 py-4 rounded-xl font-semibold text-white disabled:opacity-50 ${type === 'expense' ? 'bg-[#ff6b6b]' : type === 'income' ? 'bg-[#00d09c]' : 'bg-[#8b5cf6]'}`}
          >
            {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
