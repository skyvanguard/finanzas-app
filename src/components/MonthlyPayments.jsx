import { useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Eye, EyeOff, ListChecks, PenLine, Plus } from 'lucide-react';
import { deleteTransaction } from '../db/database';
import { MOVE_DOWN, MOVE_UP, importPagosList, moveMonthlyPayment, unmarkMonthlyPayment } from '../db/monthlyPaymentsDb';
import { BusinessRuleError, userMessage } from '../domain/errors';
import { addMonths, monthOf } from '../domain/loanSchedule';
import { CURRENCY_CODES, DEFAULT_CURRENCY, currencyUnit, formatAmount } from '../domain/money';
import {
  MARKED,
  PENDING,
  archiveMonth,
  budgetFor,
  groupColorOf,
  hasHistory,
  monthRows,
  monthTotals,
  remainingBudget,
} from '../domain/monthlyPayments';
import { planPagosImport } from '../domain/pagosImport';
import { formatMonthLong } from '../ui/dateLabels';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { FUTURE_INSTALLMENT, pagosImportSummary, untickQuestion } from '../ui/paymentTexts';
import { getLocalDate } from '../utils/dateHelpers';
import { LoanPaymentModal } from './LoanPaymentModal';
import { PaymentBudgetModal } from './PaymentBudgetModal';
import { PaymentFormModal } from './PaymentFormModal';
import { PaymentRegisterModal } from './PaymentRegisterModal';
import { PaymentRow } from './PaymentRow';

const HIDDEN_AMOUNT = '••••';
// Color del grupo de las cuotas de préstamos (el naranja de esa vista) y de un grupo sin color.
const LOAN_GROUP_COLOR = '#f59e0b';
const NO_GROUP_COLOR = 'rgba(255, 255, 255, 0.3)';
// Un respaldo de "Pagos Mensuales" pesa unos pocos KB.
const MAX_PAGOS_FILE_BYTES = 1_000_000;
const NOT_A_PAGOS_FILE = 'El archivo no es un respaldo de Pagos Mensuales';

const readPagosFile = async (file) => {
  if (file.size > MAX_PAGOS_FILE_BYTES) throw new BusinessRuleError(NOT_A_PAGOS_FILE);
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new BusinessRuleError(NOT_A_PAGOS_FILE);
  }
};

// Monedas que no son guaraníes y tienen algo pagado o pendiente en el mes.
const extraCurrenciesOf = (totals) =>
  CURRENCY_CODES.filter(
    (currency) =>
      currency !== DEFAULT_CURRENCY && (totals.paidByCurrency[currency] > 0 || totals.pendingByCurrency[currency] > 0),
  );

// Lista de pagos del mes: cada pago se tilda registrando su gasto o su
// transferencia (o solo marcándolo), y las cuotas de los préstamos aparecen
// solas. Cada mes empieza sin tildes; los meses anteriores se pueden mirar.
export default function MonthlyPayments({
  accounts,
  categories,
  loans,
  transactions,
  monthlyPayments,
  paymentSettings,
  onRefresh,
  showBalance,
  toggleBalance,
}) {
  const today = getLocalDate();
  const currentMonth = monthOf(today);
  const [month, setMonth] = useState(currentMonth);
  const [expandedKey, setExpandedKey] = useState(null);
  const [registeringPayment, setRegisteringPayment] = useState(null);
  const [payingLoan, setPayingLoan] = useState(null);
  // null: cerrado; { payment: null }: pago nuevo; { payment }: edición.
  const [formTarget, setFormTarget] = useState(null);
  const [isEditingBudget, setIsEditingBudget] = useState(false);
  const [busyKey, setBusyKey] = useState(null);
  const pagosFileInput = useRef(null);

  const rows = useMemo(
    () => monthRows({ payments: monthlyPayments, loans, transactions, month, today }),
    [monthlyPayments, loans, transactions, month, today],
  );
  const totals = monthTotals(rows);
  const paymentRows = rows.filter((row) => row.kind === 'payment');
  const extraCurrencies = extraCurrenciesOf(totals);
  const budget = budgetFor(paymentSettings.budgets, month);
  const remaining = remainingBudget(budget, totals);
  const progress = totals.totalCount > 0 ? (totals.paidCount / totals.totalCount) * 100 : 0;
  const isAllPaid = totals.totalCount > 0 && totals.paidCount === totals.totalCount;

  const money = (amount, currency = DEFAULT_CURRENCY) =>
    `${showBalance ? formatAmount(amount, currency) : HIDDEN_AMOUNT} ${currencyUnit(currency)}`;

  const rowColor = (row) =>
    row.kind === 'loan' ? LOAN_GROUP_COLOR : (groupColorOf(paymentSettings.groupColors, row.group) ?? NO_GROUP_COLOR);

  // Mes desde el que dejaría de aparecer el pago si se quita; null si nunca se hizo.
  const archivedFromOf = (payment) =>
    payment !== null && hasHistory(payment, transactions) ? archiveMonth(payment, transactions, month) : null;

  const changeMonth = (newMonth) => {
    setMonth(newMonth);
    setExpandedKey(null);
  };

  // Una escritura a la vez: mientras tanto las casillas no responden.
  const run = async (key, work, fallback) => {
    if (busyKey !== null) return;
    setBusyKey(key);
    try {
      await work();
      await onRefresh();
    } catch (error) {
      console.error(fallback, error);
      alertDialog(userMessage(error, fallback));
    } finally {
      setBusyKey(null);
    }
  };

  // Tildar abre el registro del pago (o de la cuota). Destildar deshace lo que
  // lo dejó hecho: quita la marca o, con aviso, elimina el movimiento.
  const handleTick = async (row) => {
    if (busyKey !== null) return;
    if (row.status === PENDING) {
      if (row.kind !== 'loan') setRegisteringPayment(row.payment);
      else if (row.isForecast) alertDialog(FUTURE_INSTALLMENT);
      else setPayingLoan(row.loan);
      return;
    }
    if (row.status === MARKED) {
      await run(row.key, () => unmarkMonthlyPayment(row.payment.id, month), 'Error al destildar el pago');
      return;
    }
    if (!(await confirmDialog(untickQuestion(row), { confirmLabel: 'Eliminar', isDanger: true }))) return;
    await run(row.key, () => deleteTransaction(row.transaction.id), 'Error al eliminar');
  };

  const handleMove = (row, direction) =>
    run(row.key, () => moveMonthlyPayment(row.payment.id, direction, month), 'Error al ordenar');

  const closeAndRefresh = (close) => () => {
    close();
    onRefresh();
  };

  const handlePagosFile = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    // Se vacía ya: elegir otra vez el mismo archivo tiene que volver a avisar.
    input.value = '';
    if (!file) return;
    try {
      const data = await readPagosFile(file);
      const plan = planPagosImport(data, { today, payments: monthlyPayments, loans, accounts, categories });
      const { canImport, message } = pagosImportSummary(plan);
      if (!canImport) {
        alertDialog(message);
        return;
      }
      if (!(await confirmDialog(message, { confirmLabel: 'Agregar' }))) return;
      await run('import', () => importPagosList(data), 'Error al traer la lista');
      changeMonth(currentMonth);
    } catch (error) {
      console.error('Error al leer el respaldo de Pagos Mensuales:', error);
      alertDialog(userMessage(error, 'Error al traer la lista'));
    }
  };

  return (
    <div className="space-y-5 fade-in-up pb-40">
      {/* Mes y avance */}
      <div className="bg-[#1a1a1a] rounded-xl p-5">
        <div className="flex items-center justify-between">
          <button
            onClick={() => changeMonth(addMonths(month, -1))}
            aria-label="Mes anterior"
            className="p-2 -ml-2 text-muted"
          >
            <ChevronLeft size={22} />
          </button>
          <div className="text-center">
            <p className="text-white text-lg font-semibold">{formatMonthLong(month)}</p>
            {month !== currentMonth && (
              <button onClick={() => changeMonth(currentMonth)} className="text-primary text-xs font-medium py-1">
                Volver a este mes
              </button>
            )}
          </div>
          <button
            onClick={() => changeMonth(addMonths(month, 1))}
            aria-label="Mes siguiente"
            className="p-2 -mr-2 text-muted"
          >
            <ChevronRight size={22} />
          </button>
        </div>

        <div className="mt-4 flex items-end justify-between">
          <p className="text-3xl font-bold text-white">
            {totals.paidCount}
            <span className="text-lg font-normal text-muted"> de {totals.totalCount} pagados</span>
          </p>
          <button
            onClick={toggleBalance}
            aria-label={showBalance ? 'Ocultar montos' : 'Mostrar montos'}
            className="p-2 -mr-2 text-muted"
          >
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
        <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
          <div
            className={`h-full rounded-full transition-all ${isAllPaid ? 'bg-[#00d09c]' : 'bg-primary'}`}
            style={{ width: `${progress}%` }}
          />
        </div>
        {totals.totalCount > 0 && (
          <p className="text-soft text-sm mt-3">
            {isAllPaid ? (
              <span className="text-[#00d09c]">Todo pagado este mes</span>
            ) : (
              <>
                Falta pagar: {money(totals.pendingByCurrency[DEFAULT_CURRENCY])}
                {extraCurrencies
                  .filter((currency) => totals.pendingByCurrency[currency] > 0)
                  .map((currency) => (
                    <span key={currency}>
                      {' · '}
                      {money(totals.pendingByCurrency[currency], currency)}
                    </span>
                  ))}
                {totals.hasVariablePending && ' + los de monto variable'}
              </>
            )}
          </p>
        )}
      </div>

      {/* La lista */}
      {rows.length > 0 ? (
        <ul className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
          {rows.map((row) => {
            const position = paymentRows.indexOf(row);
            return (
              <PaymentRow
                key={row.key}
                row={row}
                groupColor={rowColor(row)}
                showBalance={showBalance}
                isBusy={busyKey !== null}
                isExpanded={expandedKey === row.key}
                canMoveUp={position > 0}
                canMoveDown={position !== -1 && position < paymentRows.length - 1}
                onTick={() => handleTick(row)}
                onToggle={() => setExpandedKey(expandedKey === row.key ? null : row.key)}
                onEdit={() => setFormTarget({ payment: row.payment })}
                onMoveUp={() => handleMove(row, MOVE_UP)}
                onMoveDown={() => handleMove(row, MOVE_DOWN)}
              />
            );
          })}
        </ul>
      ) : (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <ListChecks size={40} className="text-faint mx-auto mb-3" />
          <p className="text-white font-medium">No hay pagos en {formatMonthLong(month)}</p>
          <p className="text-muted text-sm mt-2">
            Agrega lo que pagas todos los meses (alquiler, luz, internet) y tíldalo a medida que lo pagas: cada tilde
            registra el gasto en tu cuenta.
          </p>
        </div>
      )}

      {/* Totales del mes */}
      {rows.length > 0 && (
        <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
          <div className="p-4 flex items-center justify-between gap-3">
            <span className="text-soft text-sm">Total abonado</span>
            <span className="text-white font-semibold text-right">
              {money(totals.paidByCurrency[DEFAULT_CURRENCY])}
              {extraCurrencies.map((currency) => (
                <span key={currency} className="block text-sm font-medium text-soft">
                  {money(totals.paidByCurrency[currency] || 0, currency)}
                </span>
              ))}
            </span>
          </div>
          <button
            onClick={() => setIsEditingBudget(true)}
            className="w-full p-4 flex items-center justify-between gap-3 text-left"
          >
            <span className="text-soft text-sm flex items-center gap-2">
              Disponible inicial
              <PenLine size={14} className="text-primary" />
            </span>
            {budget === null ? (
              <span className="text-primary font-medium">Definir</span>
            ) : (
              <span className="text-white font-semibold">{money(budget)}</span>
            )}
          </button>
          {remaining !== null && (
            <div className="p-4 flex items-center justify-between gap-3">
              <span className="text-soft text-sm">Restante</span>
              <span className={`text-lg font-bold ${remaining < 0 ? 'text-[#ff6b6b]' : 'text-[#00d09c]'}`}>
                {remaining < 0 && showBalance ? '-' : ''}
                {money(Math.abs(remaining))}
              </span>
            </div>
          )}
        </div>
      )}

      <button
        onClick={() => setFormTarget({ payment: null })}
        className="w-full bg-[#1a1a1a] rounded-xl p-4 flex items-center justify-center gap-3 text-primary"
      >
        <Plus size={22} />
        <span className="font-medium">Agregar pago</span>
      </button>

      <button
        onClick={() => pagosFileInput.current?.click()}
        disabled={busyKey !== null}
        className="w-full bg-[#1a1a1a] rounded-xl p-3.5 flex items-center justify-center gap-2 text-soft text-sm disabled:opacity-50"
      >
        <Download size={16} />
        Traer la lista de la app Pagos Mensuales
      </button>
      <input
        ref={pagosFileInput}
        type="file"
        accept=".json,application/json"
        onChange={handlePagosFile}
        className="hidden"
      />

      {registeringPayment && (
        <PaymentRegisterModal
          payment={registeringPayment}
          month={month}
          accounts={accounts}
          categories={categories}
          onClose={() => setRegisteringPayment(null)}
          onDone={closeAndRefresh(() => setRegisteringPayment(null))}
        />
      )}

      {payingLoan && (
        <LoanPaymentModal
          loan={payingLoan}
          accounts={accounts}
          onClose={() => setPayingLoan(null)}
          onPaid={closeAndRefresh(() => setPayingLoan(null))}
        />
      )}

      {formTarget && (
        <PaymentFormModal
          payment={formTarget.payment}
          month={month}
          payments={monthlyPayments}
          groupColors={paymentSettings.groupColors}
          archivedFrom={archivedFromOf(formTarget.payment)}
          onClose={() => setFormTarget(null)}
          onSaved={closeAndRefresh(() => {
            setFormTarget(null);
            setExpandedKey(null);
          })}
        />
      )}

      {isEditingBudget && (
        <PaymentBudgetModal
          month={month}
          budget={budget}
          onClose={() => setIsEditingBudget(false)}
          onSaved={closeAndRefresh(() => setIsEditingBudget(false))}
        />
      )}
    </div>
  );
}
