import { useState } from 'react';
import { Eye, EyeOff, PenLine, Plus, Tag, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { addCategory, deleteCategory, updateCategory } from '../db/database';
import { amountToInput, currencyUnit, formatAmount, formatAmountInput, parseAmountInput } from '../domain/money';
import { userMessage } from '../domain/errors';
import { isPasteEvent } from '../ui/pasteEvent';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { DEFAULT_COLOR } from '../constants/colors';
import { ColorPicker } from '../ui/ColorPicker';
import { colorAfterTypeChange, colorsInUse, suggestColor } from '../ui/colorChoice';
import { FormModal } from './FormModal';

// El monto por defecto de una categoría siempre está en guaraníes.
const CATEGORY_CURRENCY = 'PYG';

// Vista de categorías: pestañas Gastos/Ingresos, lista y modal de alta/edición.
export default function Categories({ categories, onRefresh, showBalance, toggleBalance }) {
  const [activeType, setActiveType] = useState('expense');
  const [showForm, setShowForm] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  // Evita que un doble toque en "Crear" guarde la categoría dos veces.
  const [saving, setSaving] = useState(false);
  // True cuando el color del formulario lo eligió el usuario (no es el sugerido).
  const [hasPickedColor, setHasPickedColor] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    type: 'expense',
    color: DEFAULT_COLOR,
    isFixed: false,
    defaultAmount: '',
  });

  const filteredCategories = categories.filter((category) => category.type === activeType);

  // Colores de las otras categorías del mismo tipo: son las que se ven juntas en
  // las listas, así que entre ellas conviene no repetir.
  const colorsOfType = (type, exceptId = null) =>
    colorsInUse(
      categories.filter((category) => category.type === type),
      exceptId,
    );

  // La categoría nueva toma el tipo de la pestaña activa y un color que nadie usa.
  const openNewForm = () => {
    setEditingCategory(null);
    setHasPickedColor(false);
    setFormData({
      name: '',
      type: activeType,
      color: suggestColor(colorsOfType(activeType)),
      isFixed: false,
      defaultAmount: '',
    });
    setShowForm(true);
  };

  const openEditForm = (category) => {
    setEditingCategory(category);
    // Al editar, el color es el de la categoría: nunca se cambia solo.
    setHasPickedColor(true);
    setFormData({
      name: category.name,
      type: category.type,
      color: category.color,
      isFixed: category.isFixed || false,
      defaultAmount: category.defaultAmount ? amountToInput(category.defaultAmount, CATEGORY_CURRENCY) : '',
    });
    setShowForm(true);
  };

  // Cambia el tipo en el formulario. A una categoría nueva con el color sugerido
  // se le sugiere otro: el anterior estaba libre entre las del otro tipo.
  const changeFormType = (type) => {
    if (type === formData.type) return;
    const color = colorAfterTypeChange({ color: formData.color, hasPickedColor, usedColors: colorsOfType(type) });
    setFormData({ ...formData, type, color });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || saving) return;

    const data = {
      name: formData.name.trim(),
      type: formData.type,
      color: formData.color,
      isFixed: formData.isFixed,
      defaultAmount: parseAmountInput(formData.defaultAmount, CATEGORY_CURRENCY) || null,
    };

    setSaving(true);
    try {
      if (editingCategory) {
        await updateCategory(editingCategory.id, data);
      } else {
        await addCategory(data);
      }
      setShowForm(false);
      setEditingCategory(null);
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id, name) => {
    if (!(await confirmDialog(`¿Eliminar "${name}"?`, { confirmLabel: 'Eliminar', isDanger: true }))) return;
    try {
      await deleteCategory(id);
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al eliminar'));
    }
  };

  return (
    <div className="space-y-5 fade-in-up pb-4">
      <div className="pt-4">
        <div className="flex items-center justify-between">
          <h1 className="text-white text-lg font-semibold">Categorías</h1>
          <button onClick={toggleBalance} className="p-2 -mr-2 text-muted">
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
        <p className="text-backdrop text-sm">{categories.length} categorías</p>
      </div>

      <div className="flex gap-2 p-1 bg-[#1a1a1a] rounded-xl">
        <button
          onClick={() => setActiveType('expense')}
          className={`flex-1 py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-all ${activeType === 'expense' ? 'bg-expense text-white' : 'text-muted'}`}
        >
          <TrendingDown size={16} />
          Gastos
        </button>
        <button
          onClick={() => setActiveType('income')}
          className={`flex-1 py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-all ${activeType === 'income' ? 'bg-income text-white' : 'text-muted'}`}
        >
          <TrendingUp size={16} />
          Ingresos
        </button>
      </div>

      {filteredCategories.length === 0 ? (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#262626] flex items-center justify-center mx-auto mb-4">
            <Tag size={32} className="text-faint" />
          </div>
          <p className="text-muted">Sin categorías</p>
        </div>
      ) : (
        <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
          {filteredCategories.map((category) => (
            <div key={category.id} className="p-4 flex items-center gap-3">
              <div
                className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                style={{ background: `${category.color}20` }}
              >
                <div className="w-4 h-4 rounded-full" style={{ background: category.color }} />
              </div>
              <div className="flex-1 min-w-0" onClick={() => openEditForm(category)}>
                <p className="text-white font-medium truncate">{category.name}</p>
                {/* Solo montos > 0: con un 0 guardado, `isFixed || defaultAmount` valía 0 y React dibujaba ese "0". */}
                {(category.isFixed || category.defaultAmount > 0) && (
                  <p className="text-muted text-xs">
                    {category.isFixed ? 'Fijo' : ''}{' '}
                    {category.defaultAmount > 0
                      ? `• ${showBalance ? `${formatAmount(category.defaultAmount, CATEGORY_CURRENCY)} ${currencyUnit(CATEGORY_CURRENCY)}` : '••••'}`
                      : ''}
                  </p>
                )}
              </div>
              <button
                onClick={() => openEditForm(category)}
                className="p-3 text-primary bg-primary/10 rounded-xl shrink-0"
              >
                <PenLine size={18} />
              </button>
              <button
                onClick={() => handleDelete(category.id, category.name)}
                className="p-3 text-[#ff6b6b] bg-[#ff6b6b]/10 rounded-xl shrink-0"
              >
                <Trash2 size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      <button
        onClick={openNewForm}
        className="w-full bg-[#1a1a1a] rounded-xl p-4 flex items-center justify-center gap-3 text-primary"
      >
        <Plus size={22} />
        <span className="font-medium">Nueva categoría</span>
      </button>

      {showForm && (
        <FormModal
          isOpen={showForm}
          onClose={() => setShowForm(false)}
          title={editingCategory ? 'Editar categoría' : 'Nueva categoría'}
        >
          <form onSubmit={handleSubmit} className="px-5 py-6 space-y-6">
            <div>
              <label className="text-muted text-sm mb-2 block">Tipo</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => changeFormType('expense')}
                  className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-2 ${formData.type === 'expense' ? 'bg-expense' : 'bg-[#262626]'}`}
                >
                  <TrendingDown
                    size={18}
                    className={formData.type === 'expense' ? 'text-white' : 'text-muted'}
                  />
                  <span className={formData.type === 'expense' ? 'text-white font-medium' : 'text-muted'}>
                    Gasto
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => changeFormType('income')}
                  className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-2 ${formData.type === 'income' ? 'bg-income' : 'bg-[#262626]'}`}
                >
                  <TrendingUp
                    size={18}
                    className={formData.type === 'income' ? 'text-white' : 'text-muted'}
                  />
                  <span className={formData.type === 'income' ? 'text-white font-medium' : 'text-muted'}>
                    Ingreso
                  </span>
                </button>
              </div>
            </div>

            <div>
              <label className="text-muted text-sm mb-2 block">Nombre *</label>
              <input
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="Ej: Gasolina, Clientes..."
                className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none focus:ring-2 focus:ring-primary"
                required
              />
            </div>

            <div>
              <label className="text-muted text-sm mb-2 block">Monto por defecto (opcional)</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  value={formData.defaultAmount}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      defaultAmount: formatAmountInput(e.target.value, CATEGORY_CURRENCY, { previous: formData.defaultAmount, isPaste: isPasteEvent(e) }),
                    })
                  }
                  placeholder="0"
                  className="w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white border-none outline-none focus:ring-2 focus:ring-primary"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted">
                  {currencyUnit(CATEGORY_CURRENCY)}
                </span>
              </div>
              <p className="text-faint text-xs mt-1">Se autocompleta al seleccionar esta categoría</p>
            </div>

            <ColorPicker
              value={formData.color}
              onChange={(color) => {
                setHasPickedColor(true);
                setFormData({ ...formData, color });
              }}
              usedColors={colorsOfType(formData.type, editingCategory?.id ?? null)}
            />

            <div className="flex items-center justify-between p-4 bg-[#262626] rounded-xl">
              <div>
                <p className="text-white font-medium">¿Es gasto/ingreso fijo?</p>
                <p className="text-muted text-xs">Se repite cada mes (ej: alquiler)</p>
              </div>
              <button
                type="button"
                onClick={() => setFormData({ ...formData, isFixed: !formData.isFixed })}
                className={`w-14 h-8 rounded-full transition-colors relative ${formData.isFixed ? 'bg-primary' : 'bg-[#444]'}`}
              >
                <div
                  className={`w-6 h-6 bg-white rounded-full absolute top-1 transition-transform ${formData.isFixed ? 'translate-x-7' : 'translate-x-1'}`}
                />
              </button>
            </div>

            <div className="flex gap-3 pt-6 pb-8">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="flex-1 py-4 rounded-xl bg-[#262626] text-white font-medium"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-4 rounded-xl font-medium text-white disabled:opacity-50"
                style={{ background: formData.type === 'expense' ? 'var(--color-expense)' : 'var(--color-income)' }}
              >
                {saving ? 'Guardando...' : editingCategory ? 'Guardar' : 'Crear'}
              </button>
            </div>
          </form>
        </FormModal>
      )}
    </div>
  );
}
