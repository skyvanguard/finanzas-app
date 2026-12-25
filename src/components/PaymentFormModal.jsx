import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { addMonthlyPayment, removeMonthlyPayment, updateMonthlyPayment } from '../db/monthlyPaymentsDb';
import { userMessage } from '../domain/errors';
import {
  CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  amountInputMode,
  amountToInput,
  currencyOf,
  currencyUnit,
  formatAmountInput,
  parseAmountInput,
} from '../domain/money';
import {
  LOANS_GROUP,
  MAX_GROUP_LENGTH,
  MAX_NAME_LENGTH,
  groupColorOf,
  groupsOf,
  paymentFields,
  paymentProblem,
} from '../domain/monthlyPayments';
import { ColorPicker } from '../ui/ColorPicker';
import { suggestColor } from '../ui/colorChoice';
import { formatMonthLong } from '../ui/dateLabels';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { removeQuestion } from '../ui/paymentTexts';
import { isPasteEvent } from '../ui/pasteEvent';
import { FormModal } from './FormModal';

// Punto de un grupo que todavía no tiene color.
const NO_GROUP_COLOR = 'rgba(255, 255, 255, 0.3)';
const INPUT_CLASS =
  'w-full bg-[#262626] rounded-xl px-4 py-3 text-white border-none outline-none focus:ring-2 focus:ring-primary';

// Alta o edición de un pago de la lista del mes: nombre, grupo (con su color),
// monto previsto y, solo al crearlo, la moneda. Al editar también se puede
// quitar de la lista.
// - `payment`: el pago que se edita, o null para uno nuevo.
// - `month`: el mes que se está mirando; un pago nuevo aparece desde ahí.
// - `archivedFrom`: mes desde el que dejaría de aparecer si se quita un pago que
//   ya se hizo alguna vez; null si nunca se hizo (se borra del todo).
// - `onSaved` se llama después de guardar o quitar; `onClose`, al cancelar.
export function PaymentFormModal({ payment, month, payments, groupColors, archivedFrom, onClose, onSaved }) {
  const isEditing = payment !== null;
  const [name, setName] = useState(payment?.name ?? '');
  const [group, setGroup] = useState(payment?.group ?? '');
  const [currency, setCurrency] = useState(isEditing ? currencyOf(payment) : DEFAULT_CURRENCY);
  const [amount, setAmount] = useState(payment?.amount ? amountToInput(payment.amount, currencyOf(payment)) : '');
  const [pickedColor, setPickedColor] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  // Color para un grupo nuevo: el primero que no usa ningún otro grupo.
  const [suggestedColor] = useState(() => suggestColor(Object.values(groupColors)));

  const groupName = paymentFields({ name, group, amount: null }).group;
  const savedGroupColor = groupColorOf(groupColors, groupName);
  const groupColor = pickedColor ?? savedGroupColor ?? suggestedColor;
  const otherGroupColors = Object.entries(groupColors)
    .filter(([otherGroup]) => otherGroup !== groupName)
    .map(([, color]) => color);
  const knownGroups = groupsOf(payments).filter((known) => known !== LOANS_GROUP);

  const close = () => {
    if (!isSaving) onClose();
  };

  // Un color elegido era para el grupo que estaba escrito: con otro grupo se descarta.
  const changeGroup = (newGroup) => {
    setGroup(newGroup);
    setPickedColor(null);
  };

  // El grupo conserva su color salvo que se elija otro acá; uno nuevo se queda con el propuesto.
  const colorToSave = groupName !== '' && (pickedColor !== null || savedGroupColor === null) ? groupColor : null;

  const changeCurrency = (newCurrency) => {
    if (newCurrency === currency) return;
    // El texto escrito se interpretaría en otra unidad: se vacía.
    setCurrency(newCurrency);
    setAmount('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;
    const fields = { name, group, amount: parseAmountInput(amount, currency) };
    const problem = paymentProblem(fields);
    if (problem) {
      alertDialog(problem);
      return;
    }
    setIsSaving(true);
    try {
      // El pago y el color de su grupo se guardan juntos: si algo falla no queda nada a medias.
      const options = { groupColor: colorToSave };
      if (isEditing) await updateMonthlyPayment(payment.id, fields, options);
      else await addMonthlyPayment({ ...fields, currency }, month, options);
      onSaved();
    } catch (error) {
      console.error('Error al guardar el pago:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    if (isSaving) return;
    if (!(await confirmDialog(removeQuestion(payment, archivedFrom), { confirmLabel: 'Quitar', isDanger: true }))) return;
    setIsSaving(true);
    try {
      await removeMonthlyPayment(payment.id, month);
      onSaved();
    } catch (error) {
      console.error('Error al quitar el pago:', error);
      alertDialog(userMessage(error, 'Error al quitar el pago'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen onClose={close} title={isEditing ? 'Editar pago' : 'Nuevo pago'}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-5">
        <div>
          <label className="block text-sm text-soft mb-2">Nombre</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MAX_NAME_LENGTH}
            placeholder="Ej: Alquiler"
            className={INPUT_CLASS}
            required
          />
        </div>

        <div>
          <label className="block text-sm text-soft mb-2">Moneda</label>
          {isEditing ? (
            // La moneda de un pago no cambia: lo ya pagado está en esa moneda.
            <div className="w-full bg-[#262626] rounded-xl px-4 py-3 text-soft">
              {CURRENCIES[currency].name} ({currencyUnit(currency)})
            </div>
          ) : (
            <div className="flex gap-2">
              {CURRENCY_CODES.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => changeCurrency(code)}
                  aria-pressed={currency === code}
                  className={`flex-1 py-3 rounded-xl flex items-center justify-center font-medium text-sm ${currency === code ? 'bg-primary text-white' : 'bg-[#262626] text-muted'}`}
                >
                  {CURRENCIES[code].name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <label className="block text-sm text-soft mb-2">Monto de cada mes</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={amount}
              onChange={(e) =>
                setAmount(formatAmountInput(e.target.value, currency, { previous: amount, isPaste: isPasteEvent(e) }))
              }
              placeholder="Variable"
              className={`${INPUT_CLASS} pr-14`}
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted">{currencyUnit(currency)}</span>
          </div>
          <p className="text-muted text-xs mt-2">
            Déjalo vacío si cambia todos los meses: se escribe al pagar.
          </p>
        </div>

        <div>
          <label className="block text-sm text-soft mb-2">Grupo</label>
          <input
            type="text"
            value={group}
            onChange={(e) => changeGroup(e.target.value)}
            maxLength={MAX_GROUP_LENGTH}
            placeholder="Ej: Servicios"
            className={INPUT_CLASS}
          />
          {knownGroups.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-3">
              {knownGroups.map((known) => (
                <button
                  key={known}
                  type="button"
                  onClick={() => changeGroup(known)}
                  aria-pressed={known === groupName}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 ${known === groupName ? 'bg-white/20 text-white' : 'bg-[#262626] text-soft'}`}
                >
                  <span className="w-2 h-2 rounded-full" style={{ background: groupColorOf(groupColors, known) ?? NO_GROUP_COLOR }} />
                  {known}
                </button>
              ))}
            </div>
          )}
        </div>

        {groupName !== '' && (
          <ColorPicker
            // Cada grupo abre el selector con su propio color.
            key={groupName}
            label={`Color del grupo "${groupName}"`}
            value={groupColor}
            onChange={setPickedColor}
            usedColors={otherGroupColors}
          />
        )}

        <div className="pt-4 pb-8 space-y-3">
          <button
            type="submit"
            disabled={isSaving}
            className="w-full py-4 bg-primary rounded-xl font-semibold text-white disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : isEditing ? 'Guardar cambios' : 'Agregar pago'}
          </button>
          {isEditing ? (
            <button
              type="button"
              onClick={handleRemove}
              disabled={isSaving}
              className="w-full py-3.5 rounded-xl bg-[#262626] text-[#ff6b6b] font-medium flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Trash2 size={16} />
              Quitar de la lista
            </button>
          ) : (
            <p className="text-muted text-xs text-center">Aparece en la lista desde {formatMonthLong(month)}.</p>
          )}
        </div>
      </form>
    </FormModal>
  );
}
