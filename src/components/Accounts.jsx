import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Layers,
  PenLine,
  Plus,
  Trash2,
  TriangleAlert,
  Wallet,
  X,
} from 'lucide-react';
import {
  addAccount,
  addSubaccount,
  deleteAccount,
  deleteSubaccount,
  updateAccount,
  updateSubaccount,
} from '../db/database';
import {
  CURRENCIES,
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  amountInputMode,
  amountToInput,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
  formatListAmount,
  parseAmountInput,
  totalsByCurrency,
} from '../domain/money';
import { allocationOf } from '../domain/allocation';
import { userMessage } from '../domain/errors';
import { isPasteEvent } from '../ui/pasteEvent';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { ACCOUNT_TYPES, DEFAULT_ACCOUNT_COLOR, DEFAULT_COLOR } from '../constants/colors';
import { ColorPicker } from '../ui/ColorPicker';
import { colorsInUse, suggestColor } from '../ui/colorChoice';
import { FormModal } from './FormModal';

// Saldos de cuentas y montos asignados pueden ser negativos: el input conserva el "-".
const SIGNED = { allowNegative: true };

// La cuenta de efectivo no se borra ni cambia de tipo.
const CASH_TYPE = 'cash';

// Texto con que arranca un input al editar; vacío si el monto no está guardado.
const toInputText = (minorUnits, currency) => (minorUnits == null ? '' : amountToInput(minorUnits, currency));

// Regla para asignar a una subdivisión: 0 o negativo siempre se permite; un monto
// positivo no puede superar lo que queda disponible en la cuenta.
const exceedsAvailable = (allocated, available) => allocated > 0 && allocated > available;

const maxAvailableMessage = (available, currency) =>
  `El monto máximo disponible es ${formatAmount(available, currency)} ${currencyUnit(currency)}`;

// Ancho (en %) de una subdivisión en la barra de reparto, siempre entre 0 y 100.
const allocationWidth = (allocated, balance) => {
  if (!(balance > 0)) return 0;
  const percent = (allocated / balance) * 100;
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
};

// Formulario para crear una cuenta. Elegir un tipo también aplica su color por defecto.
// La moneda se elige acá y no se puede cambiar después.
// `usedColors`: colores de las demás cuentas, para marcarlos en el selector.
function NewAccountForm({ usedColors, onClose, onSave }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('digital');
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY);
  const [balance, setBalance] = useState('');
  const [color, setColor] = useState(DEFAULT_ACCOUNT_COLOR);
  const [isSaving, setIsSaving] = useState(false);

  const handleCurrencyChange = (nextCurrency) => {
    if (nextCurrency === currency) return;
    setCurrency(nextCurrency);
    // El saldo escrito estaba en la otra moneda: se borra para no reinterpretarlo.
    setBalance('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    try {
      await addAccount({
        name: name.trim(),
        type,
        currency,
        balance: parseAmountInput(balance, currency, SIGNED),
        color,
        icon: type,
      });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Nueva cuenta" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div>
          <label className="text-soft text-sm mb-2 block">Nombre de la cuenta</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Mi billetera, Banco..."
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-lg border-none outline-none focus:ring-2 focus:ring-primary"
            autoFocus
          />
        </div>

        <div>
          <label className="text-soft text-sm mb-3 block">Tipo de cuenta</label>
          <div className="grid grid-cols-2 gap-3">
            {ACCOUNT_TYPES.map((accountType) => {
              const Icon = accountType.icon;
              const isSelected = type === accountType.id;
              return (
                <button
                  key={accountType.id}
                  type="button"
                  onClick={() => {
                    setType(accountType.id);
                    setColor(accountType.color);
                  }}
                  className={`p-4 rounded-xl flex items-center gap-3 border-2 transition-all ${isSelected ? 'bg-primary border-primary' : 'bg-[#262626] border-[#262626]'}`}
                >
                  <Icon size={24} className={isSelected ? 'text-white' : 'text-muted'} />
                  <span className={`font-medium ${isSelected ? 'text-white' : 'text-soft'}`}>
                    {accountType.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-soft text-sm mb-3 block">Moneda</label>
          <div className="grid grid-cols-2 gap-3">
            {CURRENCY_CODES.map((code) => {
              const isSelected = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => handleCurrencyChange(code)}
                  className={`p-4 rounded-xl flex items-center gap-3 border-2 transition-all ${isSelected ? 'bg-primary border-primary' : 'bg-[#262626] border-[#262626]'}`}
                >
                  <span className={`font-bold ${isSelected ? 'text-white' : 'text-muted'}`}>{currencyUnit(code)}</span>
                  <span className={`font-medium ${isSelected ? 'text-white' : 'text-soft'}`}>
                    {CURRENCIES[code].name}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-faint text-xs mt-2">No se puede cambiar después de crear la cuenta</p>
        </div>

        <div>
          <label className="text-soft text-sm mb-2 block">Balance inicial</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={balance}
              onChange={(e) => setBalance(formatAmountInput(e.target.value, currency, { ...SIGNED, previous: balance, isPaste: isPasteEvent(e) }))}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-primary"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted text-lg">
              {currencyUnit(currency)}
            </span>
          </div>
        </div>

        <ColorPicker value={color} onChange={setColor} usedColors={usedColors} />

        <div className="pt-8 pb-12">
          <button
            type="submit"
            disabled={!name.trim() || isSaving}
            className="w-full py-4 rounded-xl bg-primary text-white font-semibold text-lg disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : 'Crear cuenta'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}

// Formulario para crear una subdivisión; el monto no puede superar lo que queda sin asignar.
// `currency` es la moneda de la cuenta: el monto asignado se expresa en ella.
// `usedColors`: colores de las otras subdivisiones de la cuenta; la nueva arranca con uno libre.
function NewSubaccountForm({ accountId, accountBalance, existingAllocated, currency, usedColors, onClose, onSave }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [color, setColor] = useState(() => suggestColor(usedColors));
  const [isSaving, setIsSaving] = useState(false);

  const available = accountBalance - existingAllocated;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    const allocated = parseAmountInput(amount, currency);
    if (exceedsAvailable(allocated, available)) {
      alertDialog(maxAvailableMessage(available, currency));
      return;
    }

    setIsSaving(true);
    try {
      await addSubaccount(accountId, { name: name.trim(), allocated, color });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Nueva subdivisión" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div className="bg-[#262626] rounded-xl p-4">
          <p className="text-soft text-sm">Disponible para asignar</p>
          <p className="text-white text-xl font-bold">
            {formatAmount(available, currency)} <span className="text-muted text-sm">{currencyUnit(currency)}</span>
          </p>
        </div>

        <div>
          <label className="text-soft text-sm mb-2 block">Nombre</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Ahorros, Vacaciones, Emergencias..."
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white border-none outline-none focus:ring-2 focus:ring-primary"
            autoFocus
          />
        </div>

        <div>
          <label className="text-soft text-sm mb-2 block">Monto asignado</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={amount}
              onChange={(e) => setAmount(formatAmountInput(e.target.value, currency, { previous: amount, isPaste: isPasteEvent(e) }))}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-primary"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted text-lg">
              {currencyUnit(currency)}
            </span>
          </div>
        </div>

        <ColorPicker value={color} onChange={setColor} usedColors={usedColors} />

        <div className="pt-6 pb-12">
          <button
            type="submit"
            disabled={!name.trim() || isSaving}
            className="w-full py-4 rounded-xl bg-primary text-white font-semibold disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : 'Crear subdivisión'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}

// Fila de una cuenta: saldo, barra de reparto y lista desplegable de subdivisiones
// con edición en línea.
function AccountCard({ account, onEdit, onDelete, onRefresh, showBalance }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showNewSubaccount, setShowNewSubaccount] = useState(false);
  const [editingSubaccountId, setEditingSubaccountId] = useState(null);
  const [editAmount, setEditAmount] = useState('');
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');

  const Icon = ACCOUNT_TYPES.find((accountType) => accountType.id === account.type)?.icon || Wallet;
  const currency = currencyOf(account);
  const subaccounts = account.subaccounts || [];
  const { totalAllocated, unallocated, overAllocated } = allocationOf(account);

  const startEditingSubaccount = (sub) => {
    setEditingSubaccountId(sub.id);
    setEditAmount(toInputText(sub.allocated, currency));
    setEditName(sub.name ?? '');
    setEditColor(sub.color ?? '');
  };

  const handleSaveSubaccount = async (sub) => {
    const currentAllocated = sub.allocated || 0;
    const allocated = parseAmountInput(editAmount, currency, SIGNED);
    // Lo disponible para esta subdivisión incluye lo que ya tiene asignado. Mantener
    // o bajar el monto nunca empeora el reparto, así que solo se valida si sube.
    const available = unallocated + currentAllocated;
    if (allocated > currentAllocated && exceedsAvailable(allocated, available)) {
      alertDialog(maxAvailableMessage(available, currency));
      return;
    }

    try {
      // Nombre vacío: se conserva el anterior.
      await updateSubaccount(account.id, sub.id, {
        name: editName.trim() || sub.name,
        allocated,
        color: editColor || sub.color,
      });
      setEditingSubaccountId(null);
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
    }
  };

  const handleDeleteSubaccount = async (subaccountId, subaccountName) => {
    if (!(await confirmDialog(`¿Eliminar "${subaccountName}"?`, { confirmLabel: 'Eliminar', isDanger: true }))) return;
    try {
      await deleteSubaccount(account.id, subaccountId);
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al eliminar'));
    }
  };

  const handleSubaccountCreated = () => {
    setShowNewSubaccount(false);
    onRefresh();
  };

  return (
    <>
      <div>
        <div className="p-4">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: `${account.color}20` }}
            >
              <Icon size={20} style={{ color: account.color }} />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-white font-medium line-clamp-2 break-words">{account.name}</p>
              <p className="text-muted text-xs">
                {ACCOUNT_TYPES.find((accountType) => accountType.id === account.type)?.label}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <p className={`font-semibold ${account.balance >= 0 ? 'text-white' : 'text-[#ff6b6b]'}`}>
                {showBalance ? formatListAmount(account.balance, currency) : '••••'}
              </p>
              <button onClick={() => onEdit(account)} className="p-2 text-primary">
                <PenLine size={16} />
              </button>
              {account.type !== CASH_TYPE && (
                <button onClick={() => onDelete(account)} className="p-2 text-[#ff6b6b]">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          </div>

          {subaccounts.length > 0 && (
            <div className="mt-3">
              <div className="h-2 bg-[#262626] rounded-full overflow-hidden flex">
                {subaccounts.map((sub) => (
                  <div
                    key={sub.id}
                    className="h-full"
                    style={{
                      width: `${allocationWidth(sub.allocated, account.balance)}%`,
                      backgroundColor: sub.color,
                    }}
                  />
                ))}
              </div>
              {overAllocated > 0 && (
                <p className="mt-2 flex items-start gap-1.5 text-[#f59e0b] text-xs">
                  <TriangleAlert size={14} className="shrink-0 mt-px" />
                  Las subdivisiones suman más que el saldo de la cuenta.
                </p>
              )}
            </div>
          )}

          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="w-full mt-3 flex items-center justify-center gap-2 text-soft text-sm py-2"
          >
            <Layers size={16} />
            {subaccounts.length > 0
              ? `${subaccounts.length} ${subaccounts.length === 1 ? 'subdivisión' : 'subdivisiones'}`
              : 'Agregar subdivisiones'}
            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>

        {isExpanded && (
          <div className="border-t border-[#262626] px-4 pb-4">
            {subaccounts.map((sub) => (
              <div key={sub.id} className="py-3 border-b border-[#262626] last:border-0">
                {editingSubaccountId === sub.id ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Nombre"
                      className="w-full bg-[#262626] rounded-lg px-3 py-2 text-sm text-white"
                      autoFocus
                    />
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          inputMode={amountInputMode(currency)}
                          value={editAmount}
                          onChange={(e) =>
                            setEditAmount(formatAmountInput(e.target.value, currency, { ...SIGNED, previous: editAmount, isPaste: isPasteEvent(e) }))
                          }
                          placeholder="Monto"
                          className="w-full bg-[#262626] rounded-lg px-3 py-2 text-sm text-white"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-muted text-xs">
                          {currencyUnit(currency)}
                        </span>
                      </div>
                      <button
                        onClick={() => handleSaveSubaccount(sub)}
                        className="p-2 text-[#00d09c] bg-[#00d09c]/10 rounded-lg"
                      >
                        <Check size={16} />
                      </button>
                      <button
                        onClick={() => setEditingSubaccountId(null)}
                        className="p-2 text-muted bg-[#262626] rounded-lg"
                      >
                        <X size={16} />
                      </button>
                    </div>
                    <div className="pt-2">
                      <ColorPicker
                        value={editColor}
                        onChange={setEditColor}
                        usedColors={colorsInUse(subaccounts, sub.id)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sub.color }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm truncate">{sub.name}</p>
                    </div>
                    <span className="text-white text-sm font-medium">
                      {showBalance ? formatListAmount(sub.allocated, currency) : '••••'}
                    </span>
                    <button
                      onClick={() => startEditingSubaccount(sub)}
                      className="p-1.5 text-primary"
                    >
                      <PenLine size={14} />
                    </button>
                    <button
                      onClick={() => handleDeleteSubaccount(sub.id, sub.name)}
                      className="p-1.5 text-[#ff6b6b]"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>
            ))}

            {unallocated > 0 && subaccounts.length > 0 && (
              <div className="flex items-center gap-3 py-3 border-b border-[#262626]">
                <div className="w-3 h-3 rounded-full shrink-0 bg-[#444]" />
                <div className="flex-1">
                  <p className="text-soft text-sm">Sin asignar</p>
                </div>
                <span className="text-soft text-sm">
                  {showBalance ? formatListAmount(unallocated, currency) : '••••'}
                </span>
              </div>
            )}

            {/* Un gasto sin subdivisión baja el saldo pero no lo asignado: se muestra cuánto sobra. */}
            {overAllocated > 0 && (
              <div className="flex items-center gap-3 py-3 border-b border-[#262626]">
                <TriangleAlert size={14} className="shrink-0 text-[#f59e0b]" />
                <div className="flex-1">
                  <p className="text-[#f59e0b] text-sm">Asignado de más</p>
                </div>
                <span className="text-[#f59e0b] text-sm">
                  {showBalance ? formatListAmount(overAllocated, currency) : '••••'}
                </span>
              </div>
            )}

            <button
              onClick={() => setShowNewSubaccount(true)}
              className="w-full mt-3 py-3 flex items-center justify-center gap-2 text-primary bg-[#262626] rounded-xl"
            >
              <Plus size={18} />
              <span className="font-medium text-sm">Nueva subdivisión</span>
            </button>
          </div>
        )}
      </div>

      {showNewSubaccount && (
        <NewSubaccountForm
          accountId={account.id}
          accountBalance={account.balance}
          existingAllocated={totalAllocated}
          currency={currency}
          usedColors={colorsInUse(subaccounts)}
          onClose={() => setShowNewSubaccount(false)}
          onSave={handleSubaccountCreated}
        />
      )}
    </>
  );
}

// Tipo de la cuenta de efectivo: solo se muestra, porque no se puede cambiar.
function ReadOnlyAccountType({ typeId }) {
  const accountType = ACCOUNT_TYPES.find((option) => option.id === typeId);
  const Icon = accountType?.icon || Wallet;
  return (
    <div>
      <label className="text-soft text-sm mb-2 block">Tipo de cuenta</label>
      <div className="w-full bg-[#262626] rounded-xl px-4 py-4 flex items-center gap-3">
        <Icon size={24} className="text-muted" />
        <span className="text-white text-lg">{accountType?.label}</span>
      </div>
      <p className="text-faint text-xs mt-2">El tipo de la cuenta de efectivo no se puede cambiar</p>
    </div>
  );
}

// Formulario para editar nombre, tipo, saldo y color de una cuenta existente.
// La moneda solo se muestra: no se puede cambiar. La cuenta de efectivo tampoco
// cambia de tipo (no se puede borrar) y ninguna otra puede pasar a ser de efectivo.
function EditAccountForm({ account, usedColors, onClose, onSave }) {
  const currency = currencyOf(account);
  const isCash = account.type === CASH_TYPE;
  const selectableTypes = ACCOUNT_TYPES.filter((accountType) => accountType.id !== CASH_TYPE);
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type);
  const [balance, setBalance] = useState(toInputText(account.balance, currency));
  const [color, setColor] = useState(account.color || DEFAULT_COLOR);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    const savedType = isCash ? CASH_TYPE : type;
    setIsSaving(true);
    try {
      await updateAccount(account.id, {
        name: name.trim(),
        type: savedType,
        balance: parseAmountInput(balance, currency, SIGNED),
        color,
        icon: savedType,
      });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Editar cuenta" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div>
          <label className="text-soft text-sm mb-2 block">Nombre de la cuenta</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-lg border-none outline-none focus:ring-2 focus:ring-primary"
            autoFocus
          />
        </div>

        {isCash ? (
          <ReadOnlyAccountType typeId={account.type} />
        ) : (
          <div>
            <label className="text-soft text-sm mb-3 block">Tipo de cuenta</label>
            <div className="grid grid-cols-2 gap-3">
              {selectableTypes.map((accountType) => {
                const Icon = accountType.icon;
                const isSelected = type === accountType.id;
                return (
                  <button
                    key={accountType.id}
                    type="button"
                    onClick={() => setType(accountType.id)}
                    className={`p-4 rounded-xl flex items-center gap-3 border-2 transition-all ${isSelected ? 'bg-primary border-primary' : 'bg-[#262626] border-[#262626]'}`}
                  >
                    <Icon size={24} className={isSelected ? 'text-white' : 'text-muted'} />
                    <span className={`font-medium ${isSelected ? 'text-white' : 'text-soft'}`}>
                      {accountType.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <label className="text-soft text-sm mb-2 block">Moneda</label>
          <div className="w-full bg-[#262626] rounded-xl px-4 py-4 flex items-center justify-between">
            <span className="text-white text-lg">{CURRENCIES[currency].name}</span>
            <span className="text-muted text-lg">{currencyUnit(currency)}</span>
          </div>
          <p className="text-faint text-xs mt-2">La moneda de una cuenta no se puede cambiar</p>
        </div>

        <div>
          <label className="text-soft text-sm mb-2 block">Balance actual</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={balance}
              onChange={(e) => setBalance(formatAmountInput(e.target.value, currency, { ...SIGNED, previous: balance, isPaste: isPasteEvent(e) }))}
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-primary"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted text-lg">
              {currencyUnit(currency)}
            </span>
          </div>
        </div>

        <ColorPicker value={color} onChange={setColor} usedColors={usedColors} />

        <div className="flex gap-3 pt-6 pb-12">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!name.trim() || isSaving}
            className="flex-1 py-4 rounded-xl bg-primary text-white font-semibold disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}

// Vista de cuentas: total general, lista de cuentas y modales de alta y edición.
export default function Accounts({ accounts, onRefresh, showBalance, toggleBalance }) {
  const [showNewAccount, setShowNewAccount] = useState(false);
  const [editingAccount, setEditingAccount] = useState(null);

  // Un total por moneda; los guaraníes siempre aparecen, el resto solo si hay cuentas.
  const totals = totalsByCurrency(accounts);
  const totalCurrencies = CURRENCY_CODES.filter((code) => totals[code] !== undefined);

  const handleDelete = async (account) => {
    if (!(await confirmDialog(`¿Eliminar "${account.name}"?`, { confirmLabel: 'Eliminar', isDanger: true }))) return;
    try {
      await deleteAccount(account.id);
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al eliminar'));
    }
  };

  const handleEdit = (account) => {
    setEditingAccount(account);
  };

  const handleAccountCreated = () => {
    setShowNewAccount(false);
    onRefresh();
  };

  const handleAccountUpdated = () => {
    setEditingAccount(null);
    onRefresh();
  };

  return (
    <>
      <div className="space-y-4 fade-in-up pb-4">
        <div className="pt-2">
          <div className="flex items-center justify-between mb-1">
            <p className="text-white text-lg font-semibold">Total en cuentas</p>
            <button onClick={toggleBalance} className="icon-over-wallpaper p-2 -mr-2 text-backdrop">
              {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
            </button>
          </div>
          {totalCurrencies.map((code) => (
            <p key={code} className="text-white text-3xl font-bold tracking-tight">
              {showBalance ? formatAmount(totals[code], code) : '••••••••'}{' '}
              <span className="text-lg text-backdrop">{currencyUnit(code)}</span>
            </p>
          ))}
        </div>

        {accounts.length > 0 && (
          <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
            {accounts.map((account) => (
              <AccountCard
                key={account.id}
                account={account}
                onEdit={handleEdit}
                onDelete={handleDelete}
                onRefresh={onRefresh}
                showBalance={showBalance}
              />
            ))}
          </div>
        )}

        <button
          onClick={() => setShowNewAccount(true)}
          className="w-full bg-[#1a1a1a] rounded-xl p-4 flex items-center justify-center gap-3 text-primary"
        >
          <Plus size={22} />
          <span className="font-medium">Agregar cuenta</span>
        </button>
      </div>

      {showNewAccount && (
        <NewAccountForm
          usedColors={colorsInUse(accounts)}
          onClose={() => setShowNewAccount(false)}
          onSave={handleAccountCreated}
        />
      )}
      {editingAccount && (
        <EditAccountForm
          account={editingAccount}
          usedColors={colorsInUse(accounts, editingAccount.id)}
          onClose={() => setEditingAccount(null)}
          onSave={handleAccountUpdated}
        />
      )}
    </>
  );
}
