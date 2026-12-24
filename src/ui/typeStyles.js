// Colores por tipo de movimiento (ingreso, gasto, transferencia).
// Salen de las variables del tema, así que siguen lo que el usuario elige en Ajustes.

const TYPE_TEXT_CLASS = {
  income: 'text-income',
  expense: 'text-expense',
  transfer: 'text-transfer',
};

const TYPE_COLOR = {
  income: 'var(--color-income)',
  expense: 'var(--color-expense)',
  transfer: 'var(--color-transfer)',
};

// Cuánto del color del tipo lleva el fondo del ícono; el resto es transparente.
const ICON_TINT_PERCENT = 8;
const NEUTRAL_ICON_BACKGROUND = 'rgba(38, 38, 38, 0.08)';

/**
 * Un color CSS mezclado con transparente.
 * @param {string} color cualquier color CSS, también `var(--…)`
 * @param {number} percent cuánto del color queda, de 0 a 100
 * @returns {string}
 */
export const tint = (color, percent) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/**
 * @param {string} type tipo de movimiento
 * @returns {string} clase de Tailwind para el texto o el ícono de ese tipo
 */
export const typeTextClass = (type) => TYPE_TEXT_CLASS[type] ?? 'text-white';

/**
 * @param {string} type tipo de movimiento
 * @returns {string} fondo CSS, apenas teñido, para el ícono de ese tipo
 */
export const typeIconBackground = (type) =>
  TYPE_COLOR[type] ? tint(TYPE_COLOR[type], ICON_TINT_PERCENT) : NEUTRAL_ICON_BACKGROUND;
