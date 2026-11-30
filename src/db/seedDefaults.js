// Datos con los que arranca una base vacía: una cuenta de efectivo y categorías
// de ejemplo. La app nunca trae datos de nadie empaquetados.

export const DEFAULT_ACCOUNTS = [
  { name: 'Efectivo', type: 'cash', balance: 0, color: '#00d09c', icon: 'banknote' },
];

const EXPENSE_CATEGORIES = [
  { name: 'Alquiler', type: 'expense', icon: 'home', color: '#ef4444', isFixed: true },
  { name: 'Servicios', type: 'expense', icon: 'zap', color: '#f97316', isFixed: true },
  { name: 'Internet', type: 'expense', icon: 'wifi', color: '#f59e0b', isFixed: true },
  { name: 'Teléfono', type: 'expense', icon: 'smartphone', color: '#eab308', isFixed: true },
  { name: 'Supermercado', type: 'expense', icon: 'shopping-cart', color: '#22c55e', isFixed: false },
  { name: 'Transporte', type: 'expense', icon: 'car', color: '#14b8a6', isFixed: false },
  { name: 'Comida', type: 'expense', icon: 'utensils', color: '#f97316', isFixed: false },
  { name: 'Salud', type: 'expense', icon: 'heart', color: '#ec4899', isFixed: false },
  { name: 'Entretenimiento', type: 'expense', icon: 'tv', color: '#a855f7', isFixed: false },
  { name: 'Otros', type: 'expense', icon: 'more-horizontal', color: '#64748b', isFixed: false },
];

const INCOME_CATEGORIES = [
  { name: 'Salario', type: 'income', icon: 'briefcase', color: '#22c55e', isFixed: true },
  { name: 'Freelance', type: 'income', icon: 'code', color: '#3b82f6', isFixed: false },
  { name: 'Ventas', type: 'income', icon: 'shopping-bag', color: '#10b981', isFixed: false },
  { name: 'Otros ingresos', type: 'income', icon: 'plus-circle', color: '#06b6d4', isFixed: false },
];

export const DEFAULT_CATEGORIES = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
