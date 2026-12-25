import { useState } from 'react';
import { ArrowLeftRight, Check, ChevronDown, TrendingDown } from 'lucide-react';
import { markMonthlyPayment, registerMonthlyPayment } from '../db/monthlyPaymentsDb';
import { userMessage } from '../domain/errors';
import { monthOf } from '../domain/loanSchedule';
import {
  CURRENCIES,
  accountsInCurrency,
  amountInputMode,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
} from '../domain/money';
import { formatMonthLong } from '../ui/dateLabels';
import { alertDialog } from '../ui/dialogs';
import { isPasteEvent } from '../ui/pasteEvent';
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
} from '../ui/paymentRegister';
import { getLocalDate } from '../utils/dateHelpers';
import { FormModal } from './FormModal';

const MODES = [
  { id: EXPENSE_MODE, label: 'Gasto', icon: TrendingDown, activeClass: 'bg-expense text-white' },
  { id: TRANSFER_MODE, label: 'Transferir', icon: ArrowLeftRight, activeClass: 'bg-transfer text-white' },
  { id: MARK_MODE, label: 'Solo marcar', icon: Check, activeClass: 'bg-white/20 text-white' },
];

const SUBMIT_LABEL = {
  [EXPENSE_MODE]: 'Registrar gasto',
  [TRANSFER_MODE]: 'Registrar transferencia',
  [MARK_MODE]: 'Marcar como pagado',
};

const SELECT_CLASS =
  'w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none';

function SelectField({ label, value, onChange, children }) {
  return (
    <div>
      <label className="text-soft text-sm mb-2 block">{label}</label>
      <div className="relative">
        <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={SELECT_CLASS}>
          {children}
        </select>
        <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
      </div>
    </div>
  );
}

// Deja hecho un pago del mes: registrando el gasto o la transferencia (que
// mueve los saldos), o solo marcándolo. Abre con lo que se usó la última vez.
// `onDone` se llama cuando quedó guardado; `onClose`, al cancelar.
export function PaymentRegisterModal({ payment, month, accounts, categories, onClose, onDone }) {
  const [fields, setFields] = useState(() => initialRegisterFields(payment, accounts, categories, getLocalDate()));
  const [isSaving, setIsSaving] = useState(false);

  const currency = currencyOf(payment);
  const unit = currencyUnit(currency);
  const usableAccounts = accountsInCurrency(accounts, currency);
  const hasAccounts = usableAccounts.length > 0;
  const account = usableAccounts.find((candidate) => candidate.id === fields.accountId);
  const destinations = destinationAccounts(fields, payment, accounts);
  const destination = destinations.find((candidate) => candidate.id === fields.toAccountId);
  const expenseCategories = categories.filter((category) => category.type === 'expense');
  const isMark = fields.mode === MARK_MODE;
  const isTransfer = fields.mode === TRANSFER_MODE;
  const isOtherMonth = !isMark && fields.date && monthOf(fields.date) !== month;

  const accountLabel = (option) => `${option.name} (${formatAmount(option.balance, currency)} ${unit})`;
  const subaccountLabel = (option) => `${option.name} (${formatAmount(option.allocated, currency)} ${unit})`;

  // No se cierra mientras se guarda: al terminar cerraría lo que hubiera abierto.
  const close = () => {
    if (!isSaving) onClose();
  };

  const handleAmountChange = (e) => {
    const amount = formatAmountInput(e.target.value, currency, { previous: fields.amount, isPaste: isPasteEvent(e) });
    setFields((current) => ({ ...current, amount }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    const problem = registerProblem(fields, payment, accounts);
    if (problem) {
      alertDialog(problem);
      return;
    }
    setIsSaving(true);
    try {
      if (isMark) await markMonthlyPayment(payment.id, month, enteredAmount(fields, payment));
      else await registerMonthlyPayment(payment.id, month, movementFrom(fields, payment, accounts));
      onDone();
    } catch (error) {
      console.error('Error al registrar el pago:', error);
      alertDialog(userMessage(error, 'Error al registrar el pago'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen onClose={close} title="Registrar pago">
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-5">
        <div className="bg-[#262626] rounded-xl p-4 text-center">
          <p className="text-white text-lg font-semibold break-words">{payment.name}</p>
          <p className="text-soft text-sm mt-1">
            {formatMonthLong(month)}
            {payment.group ? ` · ${payment.group}` : ''}
          </p>
        </div>

        <div className="flex gap-2">
          {MODES.map((option) => {
            const Icon = option.icon;
            const isActive = fields.mode === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => setFields((current) => ({ ...current, mode: option.id }))}
                disabled={option.id !== MARK_MODE && !hasAccounts}
                aria-pressed={isActive}
                className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium text-sm disabled:opacity-40 ${isActive ? option.activeClass : 'bg-[#262626] text-muted'}`}
              >
                <Icon size={18} />
                {option.label}
              </button>
            );
          })}
        </div>

        {!hasAccounts && (
          <p className="text-soft text-sm">
            No tienes cuentas en {CURRENCIES[currency].name.toLowerCase()}: este pago solo se puede marcar.
          </p>
        )}

        <div>
          <label className="text-soft text-sm mb-2 block">{isMark ? 'Monto pagado (opcional)' : 'Monto *'}</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={fields.amount}
              onChange={handleAmountChange}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-2xl font-bold text-center text-white border-none outline-none focus:ring-2 focus:ring-primary"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted text-lg">{unit}</span>
          </div>
        </div>

        {isMark ? (
          <p className="text-soft text-sm">
            Queda tildado en la lista, pero no se registra ningún movimiento ni cambia ningún saldo. El monto solo
            cuenta para el total del mes.
          </p>
        ) : (
          <>
            <SelectField
              label={isTransfer ? 'Desde *' : 'Cuenta de pago *'}
              value={fields.accountId}
              onChange={(value) => setFields((current) => fieldsAfterAccountChange(current, value))}
            >
              <option value="">Elegir cuenta…</option>
              {usableAccounts.map((option) => (
                <option key={option.id} value={option.id}>
                  {accountLabel(option)}
                </option>
              ))}
            </SelectField>

            {account?.subaccounts?.length > 0 && (
              <SelectField
                label="Subdivisión"
                value={fields.subaccountId}
                onChange={(value) => setFields((current) => fieldsAfterIdChange(current, 'subaccountId', value))}
              >
                <option value="">General (sin subdivisión)</option>
                {account.subaccounts.map((option) => (
                  <option key={option.id} value={option.id}>
                    {subaccountLabel(option)}
                  </option>
                ))}
              </SelectField>
            )}

            {isTransfer ? (
              <>
                <SelectField
                  label="Hacia *"
                  value={fields.toAccountId}
                  onChange={(value) => setFields((current) => fieldsAfterDestinationChange(current, value))}
                >
                  <option value="">Elegir cuenta…</option>
                  {destinations.map((option) => (
                    <option key={option.id} value={option.id}>
                      {accountLabel(option)}
                    </option>
                  ))}
                </SelectField>
                {destination?.subaccounts?.length > 0 && (
                  <SelectField
                    label="Subdivisión de destino"
                    value={fields.toSubaccountId}
                    onChange={(value) => setFields((current) => fieldsAfterIdChange(current, 'toSubaccountId', value))}
                  >
                    <option value="">General (sin subdivisión)</option>
                    {destination.subaccounts.map((option) => (
                      <option key={option.id} value={option.id}>
                        {subaccountLabel(option)}
                      </option>
                    ))}
                  </SelectField>
                )}
              </>
            ) : (
              <SelectField
                label="Categoría"
                value={fields.categoryId}
                onChange={(value) => setFields((current) => fieldsAfterIdChange(current, 'categoryId', value))}
              >
                <option value="">Sin categoría</option>
                {expenseCategories.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </SelectField>
            )}

            <div>
              <label className="text-soft text-sm mb-2 block">Fecha del pago</label>
              <input
                type="date"
                value={fields.date}
                onChange={(e) => setFields((current) => ({ ...current, date: e.target.value }))}
                className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none"
              />
              {isOtherMonth && (
                <p className="text-muted text-xs mt-2">
                  Queda como el pago de {formatMonthLong(month)}, aunque la fecha sea de otro mes.
                </p>
              )}
            </div>
          </>
        )}

        <div className="flex gap-3 pt-4 pb-8">
          <button type="button" onClick={close} className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 py-4 rounded-xl bg-primary text-white font-semibold disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : SUBMIT_LABEL[fields.mode]}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
