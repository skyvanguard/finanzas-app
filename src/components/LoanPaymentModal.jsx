import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { payLoanInstallment } from '../db/database';
import { userMessage } from '../domain/errors';
import { nextDueDateOf } from '../domain/loanSchedule';
import { CURRENCIES, accountsInCurrency, currencyOf, currencyUnit, formatAmount } from '../domain/money';
import { formatDueDate } from '../ui/dateLabels';
import { alertDialog } from '../ui/dialogs';
import { getLocalDate } from '../utils/dateHelpers';
import { FormModal } from './FormModal';

// La cuenta guardada en el préstamo puede haberse borrado: preseleccionarla
// dejaría el desplegable mostrando otra cuenta mientras el pago va a la borrada.
// Además tiene que ser de la moneda del préstamo; si no, va la primera de esa moneda.
const initialAccountId = (loan, accounts) => {
  const compatible = accountsInCurrency(accounts, currencyOf(loan));
  const isLoanAccountUsable = compatible.some((account) => account.id === loan.accountId);
  return isLoanAccountUsable ? loan.accountId : (compatible[0]?.id ?? null);
};

const idOrNull = (value) => (value === '' ? null : Number(value));

// Registra el pago de la próxima cuota de un préstamo: se elige la fecha, la
// cuenta de pago y, si la cuenta tiene, la subdivisión. La usan la vista de
// préstamos y la lista de pagos del mes.
// `onPaid` se llama cuando la cuota quedó registrada; `onClose`, al cancelar.
export function LoanPaymentModal({ loan, accounts, onClose, onPaid }) {
  const today = getLocalDate();
  const [accountId, setAccountId] = useState(() => initialAccountId(loan, accounts));
  const [subaccountId, setSubaccountId] = useState(null);
  const [date, setDate] = useState(today);
  const [isProcessing, setIsProcessing] = useState(false);

  const currency = currencyOf(loan);
  const unit = currencyUnit(currency);
  const paymentAccounts = useMemo(() => accountsInCurrency(accounts, currency), [accounts, currency]);
  const account = paymentAccounts.find((candidate) => candidate.id === accountId);
  const subaccounts = account?.subaccounts || [];

  // No se cierra mientras se registra: al terminar cerraría lo que hubiera abierto.
  const close = () => {
    if (!isProcessing) onClose();
  };

  const handlePayment = async () => {
    if (!account || !date || isProcessing) return;
    setIsProcessing(true);
    try {
      await payLoanInstallment(loan.id, { accountId: account.id, subaccountId, date });
      onPaid();
    } catch (error) {
      console.error('Error al registrar la cuota:', error);
      alertDialog(userMessage(error, 'Error al procesar'));
      setIsProcessing(false);
    }
  };

  return (
    <FormModal isOpen onClose={close} title="Registrar Cuota">
      <div className="px-5 py-6 space-y-5">
        <div className="bg-[#262626] rounded-xl p-4 text-center">
          <p className="text-soft text-sm">
            Cuota {loan.paidInstallments + 1}/{loan.totalInstallments}
          </p>
          <p className="text-white text-2xl font-bold mt-1">
            {formatAmount(loan.monthlyPayment, currency)} <span className="text-muted text-base">{unit}</span>
          </p>
          <p className="text-[#f59e0b] text-sm mt-1">{loan.name}</p>
          <p className="text-soft text-xs mt-1">Vence el {formatDueDate(nextDueDateOf(loan, today))}</p>
        </div>

        <div>
          <label className="text-soft text-sm mb-2 block">Cuenta de pago</label>
          {paymentAccounts.length === 0 ? (
            <p className="bg-[#262626] rounded-xl px-4 py-3.5 text-soft text-sm">
              No tienes cuentas en {CURRENCIES[currency].name.toLowerCase()} para pagar esta cuota.
            </p>
          ) : (
            <div className="relative">
              <select
                value={accountId ?? ''}
                onChange={(e) => {
                  setAccountId(idOrNull(e.target.value));
                  setSubaccountId(null);
                }}
                className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
              >
                {paymentAccounts.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name} ({formatAmount(option.balance, currency)} {unit})
                  </option>
                ))}
              </select>
              <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            </div>
          )}
        </div>

        {subaccounts.length > 0 && (
          <div>
            <label className="text-soft text-sm mb-2 block">Subdivisión</label>
            <div className="relative">
              <select
                value={subaccountId ?? ''}
                onChange={(e) => setSubaccountId(idOrNull(e.target.value))}
                className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
              >
                <option value="">General (sin subdivisión)</option>
                {subaccounts.map((subaccount) => (
                  <option key={subaccount.id} value={subaccount.id}>
                    {subaccount.name} ({formatAmount(subaccount.allocated, currency)} {unit})
                  </option>
                ))}
              </select>
              <ChevronDown size={18} className="absolute right-4 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            </div>
          </div>
        )}

        <div>
          <label className="text-soft text-sm mb-2 block">Fecha del pago</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none"
          />
        </div>

        <div className="flex gap-3 pt-4 pb-8">
          <button onClick={close} className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium">
            Cancelar
          </button>
          <button
            onClick={handlePayment}
            disabled={isProcessing || !account || !date}
            className="flex-1 py-4 rounded-xl bg-[#f59e0b] text-white font-semibold disabled:opacity-50"
          >
            {isProcessing ? 'Procesando...' : 'Confirmar Pago'}
          </button>
        </div>
      </div>
    </FormModal>
  );
}
