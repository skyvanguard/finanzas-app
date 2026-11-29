import { Banknote, Building, Store, Wallet } from 'lucide-react';

// Paleta para elegir color de cuentas y categorías.
export const COLORS = [
  '#00d09c',
  '#8b5cf6',
  '#3b82f6',
  '#f59e0b',
  '#ff6b6b',
  '#ec4899',
  '#06b6d4',
  '#84cc16',
  '#14b8a6',
  '#f97316',
  '#ef4444',
  '#a855f7',
  '#6366f1',
  '#10b981',
  '#eab308',
];

// Tipos de cuenta disponibles, con su ícono y color por defecto.
export const ACCOUNT_TYPES = [
  { id: 'cash', label: 'Efectivo', icon: Banknote, color: '#00d09c' },
  { id: 'digital', label: 'Digital', icon: Wallet, color: '#8b5cf6' },
  { id: 'bank', label: 'Banco', icon: Building, color: '#3b82f6' },
  { id: 'business', label: 'Negocio', icon: Store, color: '#f59e0b' },
];
