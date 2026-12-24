import { Banknote, Building, Store, Wallet } from 'lucide-react';

// Paleta para elegir el color de cuentas, subdivisiones y categorías: 16 familias
// en el orden del arcoíris, cada una en tres tonos (claro, vivo y oscuro). Son
// 48 colores que se distinguen entre sí aun como un punto chico.
export const COLOR_FAMILIES = [
  { name: 'Rojo', tones: ['#fca5a5', '#ef4444', '#b91c1c'] },
  { name: 'Naranja', tones: ['#fdba74', '#f97316', '#c2410c'] },
  { name: 'Ámbar', tones: ['#fcd34d', '#f59e0b', '#b45309'] },
  { name: 'Amarillo', tones: ['#fde047', '#eab308', '#a16207'] },
  { name: 'Lima', tones: ['#bef264', '#84cc16', '#4d7c0f'] },
  { name: 'Verde', tones: ['#86efac', '#22c55e', '#15803d'] },
  { name: 'Menta', tones: ['#6ee7b7', '#00d09c', '#047857'] },
  { name: 'Turquesa', tones: ['#5eead4', '#14b8a6', '#0f766e'] },
  { name: 'Cian', tones: ['#67e8f9', '#06b6d4', '#0e7490'] },
  { name: 'Celeste', tones: ['#7dd3fc', '#0ea5e9', '#0369a1'] },
  { name: 'Azul', tones: ['#93c5fd', '#3b82f6', '#1d4ed8'] },
  { name: 'Índigo', tones: ['#a5b4fc', '#6366f1', '#4338ca'] },
  { name: 'Violeta', tones: ['#c4b5fd', '#8b5cf6', '#6d28d9'] },
  { name: 'Púrpura', tones: ['#d8b4fe', '#a855f7', '#7e22ce'] },
  { name: 'Rosa', tones: ['#f9a8d4', '#ec4899', '#be185d'] },
  { name: 'Gris', tones: ['#e2e8f0', '#94a3b8', '#64748b'] },
];

export const TONE_NAMES = ['claro', 'vivo', 'oscuro'];
const VIVID_TONE = 1;

// Todos los colores de la paleta, familia por familia.
export const COLORS = COLOR_FAMILIES.flatMap((family) => family.tones);

// Colores por defecto de un elemento nuevo.
export const DEFAULT_COLOR = COLOR_FAMILIES[6].tones[VIVID_TONE];
export const DEFAULT_ACCOUNT_COLOR = COLOR_FAMILIES[12].tones[VIVID_TONE];

// Tipos de cuenta disponibles, con su ícono y color por defecto.
export const ACCOUNT_TYPES = [
  { id: 'cash', label: 'Efectivo', icon: Banknote, color: '#00d09c' },
  { id: 'digital', label: 'Digital', icon: Wallet, color: '#8b5cf6' },
  { id: 'bank', label: 'Banco', icon: Building, color: '#3b82f6' },
  { id: 'business', label: 'Negocio', icon: Store, color: '#f59e0b' },
];
