import { useMemo, useState } from 'react';
import { format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  Check,
  ChevronDown,
  CreditCard,
  Eye,
  EyeOff,
  PenLine,
  Plus,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { addLoan, deleteLoan, editLoan, payLoanInstallment } from '../db/database';
import { userMessage } from '../domain/errors';
import {
  assumedNextDueMonth,
  daysUntilDue,
  endMonthOf,
  isMonth,
  monthOf,
  nextDueDateOf,
  nextDueMonthOf,
} from '../domain/loanSchedule';
import { isPasteEvent } from '../ui/pasteEvent';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { dueLabel } from '../ui/dueLabel';
import { getAccountName } from '../utils/dataHelpers';
import { getLocalDate } from '../utils/dateHelpers';
import {
  CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  accountsInCurrency,
  amountInputMode,
  amountToInput,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
  parseAmountInput,
  sumByCurrency,
} from '../domain/money';
import { FormModal } from './FormModal';

// Con esta cantidad de días (o menos) hasta el vencimiento, la cuota se resalta.
const DUE_SOON_DAYS = 5;

const firstAccountIdIn = (accounts, currency) => accountsInCurrency(accounts, currency)[0]?.id || '';

// Nombre de la moneda en minúsculas para las frases, p. ej. "dólares".
const currencyNameLower = (currency) => CURRENCIES[currency].name.toLowerCase();

const MIN_DUE_DAY = 1;
const MAX_DUE_DAY = 31;
// 50 años de cuotas mensuales. Sin tope, un número enorme hace que la fecha de fin
// sea inválida y la vista de préstamos falle al dibujarse.
const MAX_INSTALLMENTS = 600;

const isBlank = (value) => String(value ?? '').trim() === '';

// Texto de un input numérico o valor de un <select> de ids -> entero >= 0, o null
// si está vacío o no son solo dígitos (así nunca llega NaN, "12.5" truncado ni
// "1e3" a la base).
const toInteger = (value) => {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : null;
};

// Cuenta del préstamo: tiene que existir y ser de su moneda. Solo al editar, si no
// queda ninguna cuenta en esa moneda, se conserva la guardada (puede estar borrada)
// para poder corregir lo demás; si la guardada no es un id válido queda en null.
const resolveLoanAccount = (form, accounts, originalLoan) => {
  const formAccounts = accountsInCurrency(accounts, form.currency);
  const selectedId = toInteger(form.accountId);
  if (formAccounts.some((account) => account.id === selectedId)) return { accountId: selectedId };
  if (originalLoan && formAccounts.length === 0) return { accountId: toInteger(originalLoan.accountId) };

  const currencyName = currencyNameLower(form.currency);
  return {
    error:
      formAccounts.length === 0
        ? `No tienes cuentas en ${currencyName}: crea una primero`
        : `Elige una cuenta en ${currencyName}`,
  };
};

// Mes de la próxima cuota que muestra el formulario: el elegido o, mientras no se
// elige ninguno, el que resulta del día de vencimiento (este mes si todavía no
// pasó, y si pasó, el siguiente).
const formNextDueMonth = (form, today) => {
  if (form.nextDueMonth) return form.nextDueMonth;
  const dueDay = toInteger(form.dueDay);
  const isDueDayValid = dueDay !== null && dueDay >= MIN_DUE_DAY && dueDay <= MAX_DUE_DAY;
  return isDueDayValid ? assumedNextDueMonth(dueDay, today) : monthOf(today);
};

// "28 dic 2026" y "dic 2026". Un préstamo con datos absurdos (por ejemplo, de un
// backup editado a mano) puede dar una fecha imposible: se muestra una raya en
// vez de dejar la vista sin dibujar.
const NO_DATE = '—';
const formatWith = (date, pattern) => (isValid(date) ? format(date, pattern, { locale: es }) : NO_DATE);
const formatDueDate = (date) => formatWith(parseISO(date), 'd MMM yyyy');
const formatMonth = (month) => (isMonth(month) ? formatWith(parseISO(`${month}-01`), 'MMM yyyy') : NO_DATE);

// Valida el formulario y arma los datos del préstamo tal como se guardan.
// Devuelve { error } con un mensaje para el usuario, o { data } si todo está bien.
// La cuota queda en la unidad mínima de la moneda del formulario (centavos en dólares).
// `originalLoan` es el préstamo que se edita, o null al crear; `today` es la fecha local.
const validateLoanForm = (form, accounts, originalLoan, today) => {
  const name = form.name.trim();
  if (!name) return { error: 'Escribe un nombre para el préstamo' };

  const totalInstallments = toInteger(form.totalInstallments);
  if (totalInstallments === null || totalInstallments < 1) {
    return { error: 'El total de cuotas debe ser un número entero mayor o igual a 1' };
  }
  if (totalInstallments > MAX_INSTALLMENTS) {
    return { error: `El total de cuotas no puede ser mayor a ${MAX_INSTALLMENTS}` };
  }

  // Vacío cuenta como 0, como indica el placeholder.
  const paidInstallments = isBlank(form.paidInstallments) ? 0 : toInteger(form.paidInstallments);
  if (paidInstallments === null || paidInstallments < 0 || paidInstallments > totalInstallments) {
    return { error: `Las cuotas pagadas deben ser un número entero entre 0 y ${totalInstallments}` };
  }

  const monthlyPayment = parseAmountInput(form.monthlyPayment, form.currency);
  if (!(monthlyPayment > 0)) return { error: 'El monto mensual debe ser mayor a 0' };
  // La deuda restante es cuota × cuotas: tiene que seguir siendo un entero exacto.
  if (!Number.isSafeInteger(monthlyPayment * totalInstallments)) {
    return { error: 'El monto mensual es demasiado grande' };
  }

  const dueDay = toInteger(form.dueDay);
  if (dueDay === null || dueDay < MIN_DUE_DAY || dueDay > MAX_DUE_DAY) {
    return { error: `El día de vencimiento debe ser un número entre ${MIN_DUE_DAY} y ${MAX_DUE_DAY}` };
  }

  const nextDueMonth = formNextDueMonth(form, today);
  if (!isMonth(nextDueMonth)) return { error: 'Elige el mes en que vence la próxima cuota' };

  const { error, accountId } = resolveLoanAccount(form, accounts, originalLoan);
  if (error) return { error };

  return { data: { name, totalInstallments, paidInstallments, monthlyPayment, dueDay, nextDueMonth, accountId } };
};

// Formulario vacío en guaraníes; la cuenta por defecto es la primera en esa moneda.
const createEmptyForm = (accounts) => ({
  name: '',
  currency: DEFAULT_CURRENCY,
  totalInstallments: '',
  paidInstallments: '0',
  monthlyPayment: '',
  dueDay: '',
  // Vacío: el formulario propone el mes según el día de vencimiento.
  nextDueMonth: '',
  accountId: firstAccountIdIn(accounts, DEFAULT_CURRENCY),
});

// Préstamos en cuotas: resumen mensual, préstamos activos con su progreso,
// préstamos ya pagados y los modales para crear, editar y registrar una cuota.
export default function Loans({ loans, accounts, onRefresh, showBalance, toggleBalance }) {
  const [processingId, setProcessingId] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingLoan, setEditingLoan] = useState(null);
  const [payingLoan, setPayingLoan] = useState(null);
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [paymentSubaccountId, setPaymentSubaccountId] = useState('');
  const [formData, setFormData] = useState(createEmptyForm(accounts));
  const today = getLocalDate();

  // Porcentaje de cuotas pagadas.
  const getProgress = (paid, total) => (paid / total) * 100;

  // Deuda pendiente: cuotas que faltan por el monto de la cuota.
  const getRemainingAmount = (loan) =>
    (loan.totalInstallments - loan.paidInstallments) * loan.monthlyPayment;

  const resetForm = () => {
    setFormData(createEmptyForm(accounts));
  };

  // Abre el modal de pago (solo si quedan cuotas) con la cuenta del préstamo preseleccionada.
  const openPaymentModal = (loan) => {
    if (loan.paidInstallments >= loan.totalInstallments) return;
    setPayingLoan(loan);
    // La cuenta guardada en el préstamo puede haberse borrado: preseleccionarla
    // dejaría el desplegable mostrando otra cuenta mientras el pago va a la borrada.
    // Además tiene que ser de la moneda del préstamo; si no, va la primera de esa moneda.
    const compatibleAccounts = accountsInCurrency(accounts, currencyOf(loan));
    const loanAccountUsable = compatibleAccounts.some((account) => account.id === loan.accountId);
    setPaymentAccountId(loanAccountUsable ? loan.accountId : compatibleAccounts[0]?.id || '');
    setPaymentSubaccountId('');
  };

  // Moneda del préstamo que se está pagando y cuentas que pueden pagarlo.
  const paymentCurrency = currencyOf(payingLoan);
  const paymentUnit = currencyUnit(paymentCurrency);
  const paymentAccounts = useMemo(
    () => accountsInCurrency(accounts, paymentCurrency),
    [accounts, paymentCurrency],
  );
  const paymentAccount = useMemo(
    () => paymentAccounts.find((account) => account.id === Number(paymentAccountId)),
    [paymentAccounts, paymentAccountId],
  );
  const paymentSubaccounts = paymentAccount?.subaccounts || [];

  // Registra la cuota como gasto en la cuenta elegida y luego suma una cuota pagada al préstamo.
  const handlePayment = async () => {
    if (!payingLoan || !paymentAccount || processingId !== null) return;
    setProcessingId(payingLoan.id);
    try {
      await payLoanInstallment(payingLoan.id, {
        accountId: paymentAccount.id,
        subaccountId: toInteger(paymentSubaccountId),
        date: format(new Date(), 'yyyy-MM-dd'),
      });
      setPayingLoan(null);
      onRefresh();
    } catch (error) {
      console.error('Error al registrar la cuota:', error);
      alertDialog(userMessage(error, 'Error al procesar'));
    } finally {
      setProcessingId(null);
    }
  };

  // Valida el formulario y, si está bien, ejecuta `save(data)`. Mientras guarda el
  // botón queda desactivado y el modal no se puede cerrar (un doble toque no crea
  // duplicados); si falla, el modal queda abierto con los datos para reintentar.
  // Devuelve { result } con lo que devolvió `save`, o null si no se guardó.
  const submitLoan = async (originalLoan, save) => {
    if (isSaving) return null;
    const { error, data } = validateLoanForm(formData, accounts, originalLoan, today);
    if (error) {
      alertDialog(error);
      return null;
    }
    setIsSaving(true);
    try {
      return { result: await save(data) };
    } catch (saveError) {
      console.error('Error al guardar el préstamo:', saveError);
      alertDialog(userMessage(saveError, 'Error al guardar'));
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  // La moneda solo se elige al crear; editLoan conserva la del préstamo.
  const handleCreate = async (e) => {
    e.preventDefault();
    const outcome = await submitLoan(null, (data) =>
      addLoan({ ...data, currency: formData.currency, startDate: format(new Date(), 'yyyy-MM-dd') }),
    );
    if (!outcome) return;
    resetForm();
    setShowAddModal(false);
    onRefresh();
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    const outcome = await submitLoan(editingLoan, (data) => editLoan(editingLoan.id, data));
    if (!outcome) return;
    // editLoan devuelve null si el préstamo ya no existe: reintentar no sirve, así
    // que se avisa, se cierra el modal y se recarga la lista.
    if (!outcome.result) alertDialog('Préstamo no encontrado');
    resetForm();
    setEditingLoan(null);
    onRefresh();
  };

  // Los modales no se cierran mientras se guarda o se paga: al terminar, el
  // guardado cerraría o vaciaría el modal que estuviera abierto en ese momento.
  const closeAddModal = () => {
    if (isSaving) return;
    setShowAddModal(false);
    resetForm();
  };

  const closeEditModal = () => {
    if (isSaving) return;
    setEditingLoan(null);
    resetForm();
  };

  const closePaymentModal = () => {
    if (processingId !== null) return;
    setPayingLoan(null);
  };

  const openEditModal = (loan) => {
    const currency = currencyOf(loan);
    // Como en el pago: la cuenta del préstamo solo se conserva si sigue existiendo y
    // es de su moneda (si no, el desplegable mostraría una y se guardaría otra).
    // Sin cuentas en esa moneda se deja la que tenía, para poder editar lo demás.
    const compatibleIds = accountsInCurrency(accounts, currency).map((account) => account.id);
    const accountId = compatibleIds.includes(loan.accountId)
      ? loan.accountId
      : (compatibleIds[0] ?? loan.accountId ?? '');
    setFormData({
      name: loan.name,
      currency,
      totalInstallments: String(loan.totalInstallments),
      paidInstallments: String(loan.paidInstallments),
      monthlyPayment: amountToInput(loan.monthlyPayment, currency),
      dueDay: String(loan.dueDay),
      nextDueMonth: nextDueMonthOf(loan, today),
      accountId,
    });
    setEditingLoan(loan);
  };

  // Un borrado a la vez: mientras tanto se ignoran otros toques en la papelera.
  const handleDelete = async (id, name) => {
    if (deletingId !== null) return;
    if (!(await confirmDialog(`¿Eliminar el préstamo "${name}"?`, { confirmLabel: 'Eliminar', isDanger: true }))) return;
    setDeletingId(id);
    try {
      await deleteLoan(id);
      onRefresh();
    } catch (error) {
      console.error('Error al eliminar el préstamo:', error);
      alertDialog(userMessage(error, 'Error al eliminar'));
    } finally {
      setDeletingId(null);
    }
  };

  const updateField = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  // Al cambiar de moneda se vacía la cuota (el texto escrito se interpretaría en
  // otra unidad) y la cuenta pasa a la primera de la nueva moneda.
  const changeFormCurrency = (currency) => {
    setFormData((prev) =>
      prev.currency === currency
        ? prev
        : { ...prev, currency, monthlyPayment: '', accountId: firstAccountIdIn(accounts, currency) },
    );
  };

  const activeLoans = loans.filter((loan) => loan.paidInstallments < loan.totalInstallments);
  const paidLoans = loans.filter((loan) => loan.paidInstallments >= loan.totalInstallments);
  // Totales por moneda. Guaraníes se muestra siempre (como antes de los dólares);
  // las demás monedas, solo si tienen préstamos activos.
  const monthlyByCurrency = sumByCurrency(activeLoans, (loan) => loan.monthlyPayment);
  const debtByCurrency = sumByCurrency(activeLoans, getRemainingAmount);
  const extraCurrencies = CURRENCY_CODES.filter(
    (currency) => currency !== DEFAULT_CURRENCY && currency in monthlyByCurrency,
  );

  // Monto de una tarjeta de préstamo. En guaraníes va sin unidad, como siempre;
  // en otras monedas se agrega la unidad para no confundirlas.
  const formatCardAmount = (amount, currency) => {
    const text = showBalance ? formatAmount(amount, currency) : '••••';
    return currency === DEFAULT_CURRENCY ? text : `${text} ${currencyUnit(currency)}`;
  };

  const formAccounts = accountsInCurrency(accounts, formData.currency);

  // Formulario compartido por los modales de alta y de edición.
  const renderForm = (onSubmit, isEditing) => (
    <form onSubmit={onSubmit} className="px-5 py-6 space-y-4">
      <div>
        <label className="block text-sm text-soft mb-2">Nombre</label>
        <input
          type="text"
          value={formData.name}
          onChange={(e) => updateField('name', e.target.value)}
          placeholder="Ej: Préstamo Personal"
          className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
          required
        />
      </div>
      <div>
        <label className="block text-sm text-soft mb-2">Moneda</label>
        {isEditing ? (
          // La moneda de un préstamo no cambia: sus cuotas ya pagadas están en esa moneda.
          <div className="w-full bg-[#262626] rounded-xl px-4 py-3 text-soft">
            {CURRENCIES[formData.currency].name} ({currencyUnit(formData.currency)})
          </div>
        ) : (
          <div className="flex gap-2">
            {CURRENCY_CODES.map((currency) => (
              <button
                key={currency}
                type="button"
                onClick={() => changeFormCurrency(currency)}
                aria-pressed={formData.currency === currency}
                className={`flex-1 py-3 rounded-xl flex items-center justify-center font-medium transition-all text-sm ${formData.currency === currency ? 'bg-primary text-white' : 'bg-[#262626] text-muted'}`}
              >
                {CURRENCIES[currency].name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm text-soft mb-2">Total cuotas</label>
          <input
            type="number"
            value={formData.totalInstallments}
            onChange={(e) => updateField('totalInstallments', e.target.value)}
            placeholder="12"
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
            required
          />
        </div>
        <div>
          <label className="block text-sm text-soft mb-2">Cuotas pagadas</label>
          <input
            type="number"
            value={formData.paidInstallments}
            onChange={(e) => updateField('paidInstallments', e.target.value)}
            placeholder="0"
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      </div>
      <div>
        <label className="block text-sm text-soft mb-2">Monto mensual</label>
        <div className="relative">
          <input
            type="text"
            inputMode={amountInputMode(formData.currency)}
            value={formData.monthlyPayment}
            onChange={(e) =>
              updateField(
                'monthlyPayment',
                formatAmountInput(e.target.value, formData.currency, { previous: formData.monthlyPayment, isPaste: isPasteEvent(e) }),
              )
            }
            placeholder={formData.currency === DEFAULT_CURRENCY ? '0' : '0,00'}
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
            required
          />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted">
            {currencyUnit(formData.currency)}
          </span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-sm text-soft mb-2">Día de vencimiento</label>
          <input
            type="number"
            min="1"
            max="31"
            value={formData.dueDay}
            onChange={(e) => updateField('dueDay', e.target.value)}
            placeholder="5"
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
            required
          />
        </div>
        <div>
          <label className="block text-sm text-soft mb-2">Cuenta</label>
          <select
            value={formData.accountId}
            onChange={(e) => updateField('accountId', e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none"
            // Al editar sin cuentas en la moneda se conserva la cuenta guardada.
            required={!isEditing || formAccounts.length > 0}
          >
            {/* Sin cuentas en la moneda: la opción vacía impide crear (select requerido). */}
            {formAccounts.length === 0 && (
              <option value="">Sin cuentas en {currencyNameLower(formData.currency)}</option>
            )}
            {formAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="loan-next-due-month" className="block text-sm text-soft mb-2">
          Próxima cuota (mes)
        </label>
        <input
          id="loan-next-due-month"
          type="month"
          value={formNextDueMonth(formData, today)}
          onChange={(e) => updateField('nextDueMonth', e.target.value)}
          className="w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary"
        />
        <p className="text-muted text-xs mt-2">
          Mes en que vence la próxima cuota sin pagar. Al registrar una cuota pasa solo al mes siguiente.
        </p>
      </div>
      <div className="pt-6 pb-8">
        <button
          type="submit"
          disabled={isSaving}
          className="w-full py-4 bg-[#f59e0b] rounded-xl font-semibold text-white disabled:opacity-50"
        >
          {isSaving ? 'Guardando...' : isEditing ? 'Guardar Cambios' : 'Crear Préstamo'}
        </button>
      </div>
    </form>
  );

  return (
    <div className="space-y-5 fade-in-up pb-40">
      {/* Resumen: total mensual y deuda pendiente de los préstamos activos */}
      <div className="bg-[#1a1a1a] rounded-xl p-5">
        <div className="flex items-center justify-between mb-1">
          <p className="text-white text-lg font-semibold">Total Mensual a Pagar</p>
          <button onClick={toggleBalance} className="p-2 -mr-2 text-muted">
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
        {[DEFAULT_CURRENCY, ...extraCurrencies].map((currency) => (
          <p key={currency} className="text-3xl font-bold text-white mb-2">
            {showBalance ? formatAmount(monthlyByCurrency[currency], currency) : '••••••••'}{' '}
            <span className="text-lg font-normal text-muted">{currencyUnit(currency)}</span>
          </p>
        ))}
        <p className="text-soft text-sm">
          Deuda total: {showBalance ? formatAmount(debtByCurrency[DEFAULT_CURRENCY]) : '••••'} Gs
          {extraCurrencies.map((currency) => (
            <span key={currency}>
              {' · '}
              {showBalance ? formatAmount(debtByCurrency[currency], currency) : '••••'} {currencyUnit(currency)}
            </span>
          ))}
        </p>
      </div>

      {/* Préstamos activos */}
      {activeLoans.length > 0 && (
        <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
          {activeLoans.map((loan) => {
            const progress = getProgress(loan.paidInstallments, loan.totalInstallments);
            const daysLeft = daysUntilDue(loan, today);
            const isOverdue = daysLeft < 0;
            const isDueSoon = daysLeft <= DUE_SOON_DAYS;
            // Una cuota vencida va en el rojo de los avisos; una próxima, en el naranja de la vista.
            const dueTextClass = isOverdue ? 'text-[#ff6b6b]' : 'text-[#f59e0b]';
            const dueTintClass = isOverdue ? 'bg-[#ff6b6b]/20' : 'bg-[#f59e0b]/20';
            const isProcessing = processingId === loan.id;
            const loanCurrency = currencyOf(loan);

            return (
              <div key={loan.id}>
                <div className="p-4">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-11 h-11 shrink-0 rounded-xl flex items-center justify-center ${isDueSoon ? dueTintClass : 'bg-[#262626]'}`}
                      >
                        <CreditCard size={20} className={isDueSoon ? dueTextClass : 'text-muted'} />
                      </div>
                      <div>
                        <h3 className="text-white font-semibold">{loan.name}</h3>
                        <p className="text-xs text-muted">{getAccountName(accounts, loan.accountId)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {isDueSoon && (
                        <span
                          className={`${dueTintClass} ${dueTextClass} text-xs px-2 py-1 rounded-lg flex items-center gap-1 whitespace-nowrap`}
                        >
                          <TriangleAlert size={10} />
                          {dueLabel(daysLeft)}
                        </span>
                      )}
                      <button onClick={() => openEditModal(loan)} className="p-2 text-primary hover:text-primary">
                        <PenLine size={16} />
                      </button>
                      <button
                        onClick={() => handleDelete(loan.id, loan.name)}
                        disabled={deletingId === loan.id}
                        className="p-2 text-muted hover:text-[#ff6b6b] disabled:opacity-50"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>

                  <div className="mb-4">
                    <div className="flex justify-between text-xs mb-2">
                      <span className="text-muted">Progreso</span>
                      <span className="text-white font-medium">
                        {loan.paidInstallments}/{loan.totalInstallments} cuotas
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                      <div className="h-full bg-[#f59e0b] rounded-full transition-all" style={{ width: `${progress}%` }} />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-4">
                    <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.08)' }}>
                      <p className="text-muted text-xs mb-1">Cuota</p>
                      <p className="text-white font-semibold text-sm">
                        {formatCardAmount(loan.monthlyPayment, loanCurrency)}
                      </p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.08)' }}>
                      <p className="text-muted text-xs mb-1">Restante</p>
                      <p className="text-white font-semibold text-sm">
                        {formatCardAmount(getRemainingAmount(loan), loanCurrency)}
                      </p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.08)' }}>
                      <p className="text-muted text-xs mb-1">Próxima cuota</p>
                      <p className={`font-semibold text-sm ${isOverdue ? 'text-[#ff6b6b]' : 'text-white'}`}>
                        {formatDueDate(nextDueDateOf(loan, today))}
                      </p>
                    </div>
                    <div className="rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.08)' }}>
                      <p className="text-muted text-xs mb-1">Termina</p>
                      <p className="text-white font-semibold text-sm">{formatMonth(endMonthOf(loan, today))}</p>
                    </div>
                  </div>

                  <button
                    onClick={() => openPaymentModal(loan)}
                    disabled={isProcessing}
                    className="w-full py-3 bg-[#f59e0b] text-white font-semibold rounded-xl disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {isProcessing ? (
                      <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <>
                        <Check size={18} />
                        Registrar Cuota {loan.paidInstallments + 1}
                      </>
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Préstamos pagados por completo */}
      {paidLoans.length > 0 && (
        <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
          <div className="p-4 border-b border-[#262626]">
            <h3 className="text-white font-semibold flex items-center gap-2">
              <Check size={18} className="text-[#00d09c]" />
              Préstamos Pagados
            </h3>
          </div>
          {paidLoans.map((loan) => (
            <div
              key={loan.id}
              className="p-4 flex items-center justify-between border-b border-[#262626] last:border-0"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#00d09c]/20 flex items-center justify-center">
                  <Check size={18} className="text-[#00d09c]" />
                </div>
                <div>
                  <p className="text-white font-medium">{loan.name}</p>
                  <p className="text-xs text-muted">{loan.totalInstallments} cuotas completadas</p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button onClick={() => openEditModal(loan)} className="p-2 text-primary">
                  <PenLine size={16} />
                </button>
                <button
                  onClick={() => handleDelete(loan.id, loan.name)}
                  disabled={deletingId === loan.id}
                  className="p-2 text-muted hover:text-[#ff6b6b] disabled:opacity-50"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {loans.length === 0 && (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <CreditCard size={40} className="text-faint mx-auto mb-3" />
          <p className="text-muted">No tienes préstamos registrados</p>
        </div>
      )}

      <button
        onClick={() => {
          resetForm();
          setShowAddModal(true);
        }}
        className="w-full bg-[#1a1a1a] rounded-xl p-4 flex items-center justify-center gap-3 text-primary"
      >
        <Plus size={22} />
        <span className="font-medium">Agregar préstamo</span>
      </button>

      {showAddModal && (
        <FormModal isOpen={showAddModal} onClose={closeAddModal} title="Nuevo Préstamo">
          {renderForm(handleCreate, false)}
        </FormModal>
      )}

      {editingLoan && (
        <FormModal isOpen={!!editingLoan} onClose={closeEditModal} title="Editar Préstamo">
          {renderForm(handleUpdate, true)}
        </FormModal>
      )}

      {/* Registrar el pago de la próxima cuota */}
      {payingLoan && (
        <FormModal isOpen={!!payingLoan} onClose={closePaymentModal} title="Registrar Cuota">
          <div className="px-5 py-6 space-y-5">
            <div className="bg-[#262626] rounded-xl p-4 text-center">
              <p className="text-soft text-sm">
                Cuota {payingLoan.paidInstallments + 1}/{payingLoan.totalInstallments}
              </p>
              <p className="text-white text-2xl font-bold mt-1">
                {formatAmount(payingLoan.monthlyPayment, paymentCurrency)}{' '}
                <span className="text-muted text-base">{paymentUnit}</span>
              </p>
              <p className="text-[#f59e0b] text-sm mt-1">{payingLoan.name}</p>
              <p className="text-soft text-xs mt-1">Vence el {formatDueDate(nextDueDateOf(payingLoan, today))}</p>
            </div>

            <div>
              <label className="text-soft text-sm mb-2 block">Cuenta de pago</label>
              {paymentAccounts.length === 0 ? (
                <p className="bg-[#262626] rounded-xl px-4 py-3.5 text-soft text-sm">
                  No tienes cuentas en {currencyNameLower(paymentCurrency)} para pagar esta cuota.
                </p>
              ) : (
                <div className="relative">
                  <select
                    value={paymentAccountId}
                    onChange={(e) => {
                      setPaymentAccountId(e.target.value);
                      setPaymentSubaccountId('');
                    }}
                    className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  >
                    {paymentAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} ({formatAmount(account.balance, paymentCurrency)} {paymentUnit})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                  />
                </div>
              )}
            </div>

            {paymentSubaccounts.length > 0 && (
              <div>
                <label className="text-soft text-sm mb-2 block">Subdivisión</label>
                <div className="relative">
                  <select
                    value={paymentSubaccountId}
                    onChange={(e) => setPaymentSubaccountId(e.target.value)}
                    className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  >
                    <option value="">General (sin subdivisión)</option>
                    {paymentSubaccounts.map((subaccount) => (
                      <option key={subaccount.id} value={subaccount.id}>
                        {subaccount.name} ({formatAmount(subaccount.allocated, paymentCurrency)} {paymentUnit})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none"
                  />
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-4 pb-8">
              <button
                onClick={closePaymentModal}
                className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium"
              >
                Cancelar
              </button>
              <button
                onClick={handlePayment}
                disabled={processingId === payingLoan?.id || !paymentAccount}
                className="flex-1 py-4 rounded-xl bg-[#f59e0b] text-white font-semibold disabled:opacity-50"
              >
                {processingId === payingLoan?.id ? 'Procesando...' : 'Confirmar Pago'}
              </button>
            </div>
          </div>
        </FormModal>
      )}
    </div>
  );
}
