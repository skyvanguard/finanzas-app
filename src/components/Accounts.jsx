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
import { fmt, fmtInput, parseAmount } from '../utils/formatting';
import { ACCOUNT_TYPES, COLORS } from '../constants/colors';
import { FormModal } from './FormModal';

// Formulario para crear una cuenta. Elegir un tipo también aplica su color por defecto.
function NewAccountForm({ onClose, onSave }) {
  const [name, setName] = useState('');
  const [type, setType] = useState('digital');
  const [balance, setBalance] = useState('');
  const [color, setColor] = useState(COLORS[1]);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    try {
      await addAccount({ name: name.trim(), type, balance: parseAmount(balance), color, icon: type });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alert('Error al guardar');
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Nueva cuenta" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div>
          <label className="text-[#888] text-sm mb-2 block">Nombre de la cuenta</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Mi billetera, Banco..."
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-lg border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            autoFocus
          />
        </div>

        <div>
          <label className="text-[#888] text-sm mb-3 block">Tipo de cuenta</label>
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
                  className={`p-4 rounded-xl flex items-center gap-3 border-2 transition-all ${isSelected ? 'bg-[#8b5cf6] border-[#8b5cf6]' : 'bg-[#262626] border-[#262626]'}`}
                >
                  <Icon size={24} className={isSelected ? 'text-white' : 'text-[#666]'} />
                  <span className={`font-medium ${isSelected ? 'text-white' : 'text-[#888]'}`}>
                    {accountType.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-2 block">Balance inicial</label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={fmtInput(balance)}
              onChange={(e) => setBalance(e.target.value)}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] text-lg">Gs</span>
          </div>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-3 block">Color</label>
          <div className="flex gap-4 flex-wrap">
            {COLORS.map((colorOption) => (
              <button
                key={colorOption}
                type="button"
                onClick={() => setColor(colorOption)}
                className={`w-12 h-12 rounded-full transition-all ${color === colorOption ? 'ring-4 ring-white/30 scale-110' : ''}`}
                style={{ background: colorOption }}
              />
            ))}
          </div>
        </div>

        <div className="pt-8 pb-12">
          <button
            type="submit"
            disabled={!name.trim() || isSaving}
            className="w-full py-4 rounded-xl bg-[#8b5cf6] text-white font-semibold text-lg disabled:opacity-50"
          >
            {isSaving ? 'Guardando...' : 'Crear cuenta'}
          </button>
        </div>
      </form>
    </FormModal>
  );
}

// Formulario para crear una subdivisión; el monto no puede superar lo que queda sin asignar.
function NewSubaccountForm({ accountId, accountBalance, existingAllocated, onClose, onSave }) {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [color, setColor] = useState(COLORS[0]);
  const [isSaving, setIsSaving] = useState(false);

  const available = accountBalance - existingAllocated;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    const allocated = parseAmount(amount);
    if (allocated > available) {
      alert(`El monto máximo disponible es ${fmt(available)} Gs`);
      return;
    }

    setIsSaving(true);
    try {
      await addSubaccount(accountId, { name: name.trim(), allocated, color });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alert('Error al guardar');
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Nueva subdivisión" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div className="bg-[#262626] rounded-xl p-4">
          <p className="text-[#888] text-sm">Disponible para asignar</p>
          <p className="text-white text-xl font-bold">
            {fmt(available)} <span className="text-[#666] text-sm">Gs</span>
          </p>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-2 block">Nombre</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej: Fisco, Ahorros, Préstamo..."
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            autoFocus
          />
        </div>

        <div>
          <label className="text-[#888] text-sm mb-2 block">Monto asignado</label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={fmtInput(amount)}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] text-lg">Gs</span>
          </div>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-3 block">Color</label>
          <div className="flex gap-4 flex-wrap">
            {COLORS.map((colorOption) => (
              <button
                key={colorOption}
                type="button"
                onClick={() => setColor(colorOption)}
                className={`w-10 h-10 rounded-full transition-all ${color === colorOption ? 'ring-4 ring-white/30 scale-110' : ''}`}
                style={{ background: colorOption }}
              />
            ))}
          </div>
        </div>

        <div className="pt-6 pb-12">
          <button
            type="submit"
            disabled={!name.trim() || isSaving}
            className="w-full py-4 rounded-xl bg-[#8b5cf6] text-white font-semibold disabled:opacity-50"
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

  const Icon = ACCOUNT_TYPES.find((accountType) => accountType.id === account.type)?.icon || Wallet;
  const subaccounts = account.subaccounts || [];
  const totalAllocated = subaccounts.reduce((sum, sub) => sum + (sub.allocated || 0), 0);
  const unallocated = account.balance - totalAllocated;

  const handleSaveSubaccount = async (subaccountId) => {
    await updateSubaccount(account.id, subaccountId, {
      name: editName.trim() || undefined,
      allocated: parseAmount(editAmount),
    });
    setEditingSubaccountId(null);
    onRefresh();
  };

  const handleDeleteSubaccount = async (subaccountId, subaccountName) => {
    if (confirm(`¿Eliminar "${subaccountName}"?`)) {
      await deleteSubaccount(account.id, subaccountId);
      onRefresh();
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
              <p className="text-white font-medium truncate">{account.name}</p>
              <p className="text-[#666] text-xs">
                {ACCOUNT_TYPES.find((accountType) => accountType.id === account.type)?.label}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <p className={`font-semibold ${account.balance >= 0 ? 'text-white' : 'text-[#ff6b6b]'}`}>
                {showBalance ? fmt(account.balance) : '••••'}
              </p>
              <button onClick={() => onEdit(account)} className="p-2 text-[#8b5cf6]">
                <PenLine size={16} />
              </button>
              {account.type !== 'cash' && (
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
                      width: `${(sub.allocated / account.balance) * 100}%`,
                      backgroundColor: sub.color,
                    }}
                  />
                ))}
              </div>
            </div>
          )}

          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="w-full mt-3 flex items-center justify-center gap-2 text-[#888] text-sm py-2"
          >
            <Layers size={16} />
            {subaccounts.length > 0 ? `${subaccounts.length} subdivisiones` : 'Agregar subdivisiones'}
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
                          inputMode="numeric"
                          value={fmtInput(editAmount)}
                          onChange={(e) => setEditAmount(e.target.value)}
                          placeholder="Monto"
                          className="w-full bg-[#262626] rounded-lg px-3 py-2 text-sm text-white"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[#666] text-xs">Gs</span>
                      </div>
                      <button
                        onClick={() => handleSaveSubaccount(sub.id)}
                        className="p-2 text-[#00d09c] bg-[#00d09c]/10 rounded-lg"
                      >
                        <Check size={16} />
                      </button>
                      <button
                        onClick={() => setEditingSubaccountId(null)}
                        className="p-2 text-[#666] bg-[#262626] rounded-lg"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: sub.color }} />
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm truncate">{sub.name}</p>
                    </div>
                    <span className="text-white text-sm font-medium">
                      {showBalance ? fmt(sub.allocated) : '••••'}
                    </span>
                    <button
                      onClick={() => {
                        setEditingSubaccountId(sub.id);
                        setEditAmount(String(sub.allocated));
                        setEditName(sub.name);
                      }}
                      className="p-1.5 text-[#8b5cf6]"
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
                  <p className="text-[#888] text-sm">Sin asignar</p>
                </div>
                <span className="text-[#888] text-sm">{showBalance ? fmt(unallocated) : '••••'}</span>
              </div>
            )}

            <button
              onClick={() => setShowNewSubaccount(true)}
              className="w-full mt-3 py-3 flex items-center justify-center gap-2 text-[#8b5cf6] bg-[#262626] rounded-xl"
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
          onClose={() => setShowNewSubaccount(false)}
          onSave={handleSubaccountCreated}
        />
      )}
    </>
  );
}

// Formulario para editar nombre, tipo, saldo y color de una cuenta existente.
function EditAccountForm({ account, onClose, onSave }) {
  const [name, setName] = useState(account.name);
  const [type, setType] = useState(account.type);
  const [balance, setBalance] = useState(String(account.balance));
  const [color, setColor] = useState(account.color || COLORS[0]);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!name.trim() || isSaving) return;

    setIsSaving(true);
    try {
      await updateAccount(account.id, {
        name: name.trim(),
        type,
        balance: parseAmount(balance),
        color,
        icon: type,
      });
      onSave();
    } catch (error) {
      console.error('Error:', error);
      alert('Error al guardar');
      setIsSaving(false);
    }
  };

  return (
    <FormModal isOpen={true} onClose={onClose} title="Editar cuenta" showBackArrow={true}>
      <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
        <div>
          <label className="text-[#888] text-sm mb-2 block">Nombre de la cuenta</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-lg border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            autoFocus
          />
        </div>

        <div>
          <label className="text-[#888] text-sm mb-3 block">Tipo de cuenta</label>
          <div className="grid grid-cols-2 gap-3">
            {ACCOUNT_TYPES.map((accountType) => {
              const Icon = accountType.icon;
              const isSelected = type === accountType.id;
              return (
                <button
                  key={accountType.id}
                  type="button"
                  onClick={() => setType(accountType.id)}
                  className={`p-4 rounded-xl flex items-center gap-3 border-2 transition-all ${isSelected ? 'bg-[#8b5cf6] border-[#8b5cf6]' : 'bg-[#262626] border-[#262626]'}`}
                >
                  <Icon size={24} className={isSelected ? 'text-white' : 'text-[#666]'} />
                  <span className={`font-medium ${isSelected ? 'text-white' : 'text-[#888]'}`}>
                    {accountType.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-2 block">Balance actual</label>
          <div className="relative">
            <input
              type="text"
              inputMode="numeric"
              value={fmtInput(balance)}
              onChange={(e) => setBalance(e.target.value)}
              className="w-full bg-[#262626] rounded-xl px-4 py-4 text-white text-xl border-none outline-none focus:ring-2 focus:ring-[#8b5cf6]"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[#666] text-lg">Gs</span>
          </div>
        </div>

        <div>
          <label className="text-[#888] text-sm mb-3 block">Color</label>
          <div className="flex gap-4 flex-wrap">
            {COLORS.map((colorOption) => (
              <button
                key={colorOption}
                type="button"
                onClick={() => setColor(colorOption)}
                className={`w-12 h-12 rounded-full transition-all ${color === colorOption ? 'ring-4 ring-white/30 scale-110' : ''}`}
                style={{ background: colorOption }}
              />
            ))}
          </div>
        </div>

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
            className="flex-1 py-4 rounded-xl bg-[#8b5cf6] text-white font-semibold disabled:opacity-50"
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

  const totalBalance = accounts.reduce((sum, account) => sum + account.balance, 0);

  const handleDelete = async (account) => {
    if (confirm(`¿Eliminar "${account.name}"?`)) {
      await deleteAccount(account.id);
      onRefresh();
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
            <button onClick={toggleBalance} className="p-2 -mr-2 text-[#666]">
              {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
            </button>
          </div>
          <p className="text-white text-3xl font-bold tracking-tight">
            {showBalance ? fmt(totalBalance) : '••••••••'} <span className="text-lg text-white/50">Gs</span>
          </p>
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
          className="w-full bg-[#1a1a1a] rounded-xl p-4 flex items-center justify-center gap-3 text-[#8b5cf6]"
        >
          <Plus size={22} />
          <span className="font-medium">Agregar cuenta</span>
        </button>
      </div>

      {showNewAccount && (
        <NewAccountForm onClose={() => setShowNewAccount(false)} onSave={handleAccountCreated} />
      )}
      {editingAccount && (
        <EditAccountForm
          account={editingAccount}
          onClose={() => setEditingAccount(null)}
          onSave={handleAccountUpdated}
        />
      )}
    </>
  );
}
