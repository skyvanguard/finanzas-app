import { useState } from 'react';
import { savePaymentBudget } from '../db/monthlyPaymentsDb';
import { userMessage } from '../domain/errors';
import {
  DEFAULT_CURRENCY,
  amountInputMode,
  amountToInput,
  currencyUnit,
  formatAmountInput,
  parseAmountInput,
} from '../domain/money';
import { formatMonthLong } from '../ui/dateLabels';
import { alertDialog } from '../ui/dialogs';
import { isPasteEvent } from '../ui/pasteEvent';
import { FormModal } from './FormModal';

// Define el "Disponible inicial" del mes: la plata con la que se cuenta para
// los pagos. Siempre en guaraníes. Vale para ese mes y los siguientes; vacío,
// desde ese mes no hay disponible inicial.
// `onSaved` se llama después de guardar; `onClose`, al cancelar.
export function PaymentBudgetModal({ month, budget, onClose, onSaved }) {
  const [amount, setAmount] = useState(budget === null ? '' : amountToInput(budget, DEFAULT_CURRENCY));
  const [isSaving, setIsSaving] = useState(false);

  const close = () => {
    if (!isSaving) onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const entered = parseAmountInput(amount, DEFAULT_CURRENCY);
      await savePaymentBudget(month, entered > 0 ? entered : null);
      onSaved();
    } catch (error) {
      console.error('Error al guardar el disponible inicial:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen onClose={close} title="Disponible inicial">
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-5">
        <div>
          <label className="text-soft text-sm mb-2 block">Con cuánto cuentas para los pagos del mes</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(DEFAULT_CURRENCY)}
              value={amount}
              onChange={(e) =>
                setAmount(
                  formatAmountInput(e.target.value, DEFAULT_CURRENCY, { previous: amount, isPaste: isPasteEvent(e) }),
                )
              }
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-2xl font-bold text-center text-white border-none outline-none focus:ring-2 focus:ring-primary"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted text-lg">
              {currencyUnit(DEFAULT_CURRENCY)}
            </span>
          </div>
          <p className="text-muted text-xs mt-3">
            Vale desde {formatMonthLong(month)} en adelante, hasta que definas otro. Los meses anteriores no cambian.
            Déjalo vacío si no quieres llevar un disponible inicial.
          </p>
        </div>

        <div className="flex gap-3 pt-4 pb-8">
          <button type="button" onClick={close} className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium">
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="flex-1 py-4 rounded-xl bg-primary text-white font-semibold disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}
