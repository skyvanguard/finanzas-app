// Texto corto de cuánto falta para un vencimiento.

/**
 * @param {number} days días hasta el vencimiento; negativo si ya pasó
 * @param {string} [todayText] texto para el día del vencimiento
 * @returns {string} "4d", "Hoy" o "Atrasada 3d"
 */
export const dueLabel = (days, todayText = 'Hoy') => {
  if (days < 0) return `Atrasada ${-days}d`;
  return days === 0 ? todayText : `${days}d`;
};
