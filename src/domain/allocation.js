// Reparto del saldo de una cuenta entre sus subdivisiones. Funciones puras.

const toNumber = (value) => Number(value) || 0;

/**
 * Cuánto del saldo de la cuenta está repartido en subdivisiones.
 * Un gasto cargado sin subdivisión baja el saldo pero no lo asignado, así que
 * las subdivisiones pueden llegar a sumar más que el saldo.
 * @param {{ balance?: number, subaccounts?: { allocated?: number }[] }} account
 * @returns {{ totalAllocated: number, unallocated: number, overAllocated: number }}
 *   `unallocated` es saldo menos asignado (negativo si se asignó de más);
 *   `overAllocated` es cuánto se pasan las subdivisiones del saldo, o 0.
 */
export const allocationOf = (account) => {
  const totalAllocated = (account?.subaccounts || []).reduce((sum, sub) => sum + toNumber(sub.allocated), 0);
  const unallocated = toNumber(account?.balance) - totalAllocated;
  return { totalAllocated, unallocated, overAllocated: Math.max(0, -unallocated) };
};
