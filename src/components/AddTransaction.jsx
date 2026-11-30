import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ChevronDown, TrendingDown, TrendingUp, X } from 'lucide-react';
import { addTransaction, addTransfer } from '../db/database';
import {
  CURRENCIES,
  DEFAULT_CURRENCY,
  amountInputMode,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatAmountInput,
  formatMoney,
  parseAmountInput,
} from '../domain/money';
import { getLocalDate } from '../utils/dateHelpers';
import { FormModal } from './FormModal';

// Cuentas que pueden recibir una transferencia desde `sourceId`: todas menos la
// de origen y solo las de su misma moneda (nunca se convierte entre monedas).
const destinationsFor = (accounts, sourceId) => {
  const source = accounts.find((account) => account.id === Number(sourceId));
  return accounts.filter(
    (account) => account.id !== Number(sourceId) && currencyOf(account) === currencyOf(source),
  );
};

// Modal para cargar un gasto, un ingreso o una transferencia entre cuentas
// (opcionalmente entre subdivisiones), con selector de categoría a pantalla completa.
// El monto se escribe en la moneda de la cuenta elegida (la de origen, en transferencias).
export default function AddTransaction({ accounts, categories, onClose, onSave }) {
  const [type, setType] = useState('expense');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [subaccountId, setSubaccountId] = useState('');
  const [fromSubaccountId, setFromSubaccountId] = useState('');
  const [toSubaccountId, setToSubaccountId] = useState('');
  const [date, setDate] = useState(getLocalDate());
  const [isSaving, setIsSaving] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  const filteredCategories = categories.filter((category) => category.type === type);
  const selectedCategory = categories.find((category) => category.id === parseInt(categoryId));
  const isTransfer = type === 'transfer';

  // Subdivisiones de la cuenta elegida (origen, en transferencias).
  const sourceAccount = useMemo(
    () => accounts.find((account) => account.id === Number(accountId)),
    [accounts, accountId],
  );
  const sourceSubaccounts = sourceAccount?.subaccounts || [];
  const currency = currencyOf(sourceAccount);
  // Un monto de 0 ("0", "0,00") no se guarda.
  const hasAmount = parseAmountInput(amount, currency) > 0;

  const destinationAccount = useMemo(
    () => accounts.find((account) => account.id === Number(toAccountId)),
    [accounts, toAccountId],
  );
  const toSubaccounts = destinationAccount?.subaccounts || [];

  // Cuentas posibles como destino: todas menos la de origen, de la misma moneda.
  const destinationAccounts = useMemo(() => destinationsFor(accounts, accountId), [accounts, accountId]);

  // Hay otras cuentas, pero ninguna en la moneda del origen: no se puede transferir.
  const hasNoCompatibleDestination =
    isTransfer &&
    destinationAccounts.length === 0 &&
    accounts.some((account) => account.id !== Number(accountId));

  // Preselecciona la primera cuenta de destino si todavía no hay ninguna elegida.
  useEffect(() => {
    if (destinationAccounts.length > 0 && !toAccountId) {
      setToAccountId(destinationAccounts[0].id);
    }
  }, [destinationAccounts]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!hasAmount || !accountId || hasNoCompatibleDestination) return;

    if (isTransfer && Number(accountId) === Number(toAccountId)) {
      alert('Las cuentas deben ser diferentes');
      return;
    }

    setIsSaving(true);
    try {
      if (isTransfer) {
        await addTransfer({
          amount: parseAmountInput(amount, currency),
          description,
          fromAccountId: Number(accountId),
          toAccountId: Number(toAccountId),
          fromSubaccountId: fromSubaccountId ? Number(fromSubaccountId) : null,
          toSubaccountId: toSubaccountId ? Number(toSubaccountId) : null,
          date,
        });
      } else {
        await addTransaction({
          type,
          amount: parseAmountInput(amount, currency),
          description,
          accountId: Number(accountId),
          categoryId: categoryId ? Number(categoryId) : null,
          subaccountId: subaccountId ? Number(subaccountId) : null,
          date,
        });
      }
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alert('Error al guardar');
    } finally {
      setIsSaving(false);
    }
  };

  // Guarda el texto ya formateado en la moneda de la cuenta: separador de miles
  // y, en dólares, coma decimal con hasta dos dígitos.
  const handleAmountChange = (e) => {
    setAmount(formatAmountInput(e.target.value, currency));
  };

  // Al elegir categoría se autocompletan el monto y la descripción si están vacíos.
  // El monto sugerido de la categoría está en guaraníes: solo se usa en cuentas en guaraníes.
  const handleSelectCategory = (category) => {
    setCategoryId(category.id.toString());
    if (category.defaultAmount && !amount && currency === DEFAULT_CURRENCY) {
      setAmount(formatAmountInput(category.defaultAmount.toString(), DEFAULT_CURRENCY));
    }
    if (!description && category.name) setDescription(category.name);
    setShowCategoryPicker(false);
  };

  const handleTypeChange = (newType) => {
    setType(newType);
    setCategoryId('');
    setSubaccountId('');
    setFromSubaccountId('');
    setToSubaccountId('');
    // Sin destino compatible queda vacío, para no mostrar una cuenta de otra moneda.
    if (newType === 'transfer') {
      const otherAccounts = destinationsFor(accounts, accountId);
      setToAccountId(otherAccounts[0]?.id ?? '');
    }
  };

  // Cambia la cuenta (de origen) y limpia las subdivisiones de origen. Si la cuenta
  // nueva es de otra moneda, borra el monto (el mismo número vale otra cosa). En una
  // transferencia, si el destino quedó igual al origen o en otra moneda, lo mueve a la
  // primera cuenta compatible, o lo vacía si no hay, y descarta la subdivisión de
  // destino (los ids de subdivisión son de cada cuenta).
  const handleAccountChange = (newAccountId) => {
    const newAccount = accounts.find((account) => account.id === Number(newAccountId));
    if (currencyOf(newAccount) !== currency) setAmount('');
    setAccountId(newAccountId);
    setSubaccountId('');
    setFromSubaccountId('');
    if (!isTransfer) return;
    const otherAccounts = destinationsFor(accounts, newAccountId);
    const isDestinationValid = otherAccounts.some((account) => account.id === Number(toAccountId));
    if (isDestinationValid) return;
    setToAccountId(otherAccounts[0]?.id ?? '');
    setToSubaccountId('');
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Nuevo movimiento">
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-5">
        {/* Tipo de movimiento */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => handleTypeChange('expense')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium transition-all text-sm ${type === 'expense' ? 'bg-[#ff6b6b] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <TrendingDown size={18} />
            Gasto
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('income')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium transition-all text-sm ${type === 'income' ? 'bg-[#00d09c] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <TrendingUp size={18} />
            Ingreso
          </button>
          <button
            type="button"
            onClick={() => handleTypeChange('transfer')}
            className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-1.5 font-medium transition-all text-sm ${type === 'transfer' ? 'bg-[#8b5cf6] text-white' : 'bg-[#262626] text-[#666]'}`}
          >
            <ArrowLeftRight size={18} />
            Transferir
          </button>
        </div>

        <div>
          <label className="text-[#666] text-sm mb-2 block">Monto *</label>
          <div className="relative">
            <input
              type="text"
              inputMode={amountInputMode(currency)}
              value={formatAmountInput(amount, currency)}
              onChange={handleAmountChange}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-2xl font-bold text-center text-white border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
              required
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] text-lg">{currencyUnit(currency)}</span>
          </div>
        </div>

        {isTransfer ? (
          <>
            <div>
              <label className="text-[#666] text-sm mb-2 block">Desde *</label>
              <div className="relative">
                <select
                  value={accountId}
                  onChange={(e) => handleAccountChange(e.target.value)}
                  className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  required
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({formatMoney(account.balance, currencyOf(account))})
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={18}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                />
              </div>
            </div>

            {sourceSubaccounts.length > 0 && (
              <div>
                <label className="text-[#666] text-sm mb-2 block">Subdivisión origen</label>
                <div className="relative">
                  <select
                    value={fromSubaccountId}
                    onChange={(e) => setFromSubaccountId(e.target.value)}
                    className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  >
                    <option value="">General (sin subdivisión)</option>
                    {sourceSubaccounts.map((subaccount) => (
                      <option key={subaccount.id} value={subaccount.id}>
                        {subaccount.name} ({formatMoney(subaccount.allocated, currency)})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="text-[#666] text-sm mb-2 block">Hacia *</label>
              <div className="relative">
                <select
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  required
                >
                  {destinationAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name} ({formatMoney(account.balance, currencyOf(account))})
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={18}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                />
              </div>
              {hasNoCompatibleDestination && (
                <p className="text-[#ff6b6b] text-xs mt-2">
                  No hay otra cuenta en {CURRENCIES[currency].name.toLowerCase()}. No se puede transferir entre
                  monedas.
                </p>
              )}
            </div>

            {toSubaccounts.length > 0 && (
              <div>
                <label className="text-[#666] text-sm mb-2 block">Subdivisión destino</label>
                <div className="relative">
                  <select
                    value={toSubaccountId}
                    onChange={(e) => setToSubaccountId(e.target.value)}
                    className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  >
                    <option value="">General (sin subdivisión)</option>
                    {toSubaccounts.map((subaccount) => (
                      <option key={subaccount.id} value={subaccount.id}>
                        {subaccount.name} ({formatMoney(subaccount.allocated, currencyOf(destinationAccount))})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                  />
                </div>
              </div>
            )}
          </>
        ) : (
          <>
            <div>
              <label className="text-[#666] text-sm mb-2 block">Cuenta *</label>
              <div className="relative">
                <select
                  value={accountId}
                  onChange={(e) => handleAccountChange(e.target.value)}
                  className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  required
                >
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={18}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                />
              </div>
            </div>

            {sourceSubaccounts.length > 0 && (
              <div>
                <label className="text-[#666] text-sm mb-2 block">Subdivisión</label>
                <div className="relative">
                  <select
                    value={subaccountId}
                    onChange={(e) => setSubaccountId(e.target.value)}
                    className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white appearance-none cursor-pointer border-none outline-none"
                  >
                    <option value="">General (sin subdivisión)</option>
                    {sourceSubaccounts.map((subaccount) => (
                      <option key={subaccount.id} value={subaccount.id}>
                        {subaccount.name} ({formatMoney(subaccount.allocated, currency)})
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={18}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] pointer-events-none"
                  />
                </div>
              </div>
            )}
          </>
        )}

        {!isTransfer && (
          <div>
            <label className="text-[#666] text-sm mb-2 block">Categoría</label>
            <button
              type="button"
              onClick={() => setShowCategoryPicker(true)}
              className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-left flex items-center justify-between"
            >
              {selectedCategory ? (
                <div className="flex items-center gap-3">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center"
                    style={{ background: `${selectedCategory.color}20` }}
                  >
                    <div className="w-3 h-3 rounded-full" style={{ background: selectedCategory.color }} />
                  </div>
                  <span className="text-white">{selectedCategory.name}</span>
                </div>
              ) : (
                <span className="text-[#666]">Seleccionar categoría</span>
              )}
              <ChevronDown size={18} className="text-[#666]" />
            </button>
          </div>
        )}

        <div>
          <label className="text-[#666] text-sm mb-2 block">Descripción</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isTransfer ? 'Ej: Distribución salario...' : 'Ej: Compras del super...'}
            className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
          />
        </div>

        <div>
          <label className="text-[#666] text-sm mb-2 block">Fecha</label>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none"
            required
          />
        </div>

        <div className="flex gap-3 pt-4 pb-8">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isSaving || !hasAmount || hasNoCompatibleDestination}
            className={`flex-1 py-4 rounded-xl font-semibold text-white transition-all disabled:opacity-50 ${type === 'expense' ? 'bg-[#ff6b6b]' : type === 'income' ? 'bg-[#00d09c]' : 'bg-[#8b5cf6]'}`}
          >
            {isSaving ? 'Guardando...' : isTransfer ? 'Transferir' : 'Guardar'}
          </button>
        </div>
      </form>

      {/* Selector de categoría a pantalla completa (fuera del form) */}
      {showCategoryPicker && (
        <div className="fixed inset-0 bg-[#121212] z-60 flex flex-col">
          <div className="bg-[#1a1a1a] pt-12 pb-4 px-5 border-b border-[#2a2a2a]">
            <div className="flex items-center justify-between">
              <h3 className="text-white text-xl font-semibold">Categoría</h3>
              <button onClick={() => setShowCategoryPicker(false)} className="p-2 text-[#666]">
                <X size={24} />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-auto px-5 py-6">
            <div className="grid grid-cols-2 gap-3">
              {filteredCategories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => handleSelectCategory(category)}
                  className={`p-4 rounded-xl text-left transition-all ${categoryId === category.id.toString() ? 'bg-[#8b5cf6]/20 border-2 border-[#8b5cf6]' : 'bg-[#262626] border-2 border-transparent'}`}
                >
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center mb-2"
                    style={{ background: `${category.color}20` }}
                  >
                    <div className="w-4 h-4 rounded-full" style={{ background: category.color }} />
                  </div>
                  <p className="text-white font-medium text-sm">{category.name}</p>
                  {category.defaultAmount && (
                    <span className="text-xs text-[#8b5cf6]">{formatAmount(category.defaultAmount)} Gs</span>
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setCategoryId('');
                setShowCategoryPicker(false);
              }}
              className="w-full mt-4 py-3 bg-[#262626] rounded-xl text-[#666]"
            >
              Sin categoría
            </button>
          </div>
        </div>
      )}
    </FormModal>
  );
}
