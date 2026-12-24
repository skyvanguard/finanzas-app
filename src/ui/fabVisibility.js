// Botón flotante de "nuevo movimiento": se esconde al bajar por la lista, para
// no tapar el saldo ni los íconos de la fila que queda debajo, y vuelve al subir.

// Cerca del principio de la página el botón siempre se ve.
const ALWAYS_VISIBLE_UNTIL_PX = 48;
// Desplazamiento mínimo para cambiar de estado: sin esto, el botón tiembla
// cuando el dedo se mueve apenas.
const DIRECTION_THRESHOLD_PX = 12;

export const INITIAL_FAB_STATE = { isHidden: false, anchorY: 0 };

/**
 * Lo anotado sobre el botón vale solo para la vista en la que se anotó: al
 * entrar a otra (o al volver a la misma) el botón se ve.
 * @param {{ viewKey: string, isHidden: boolean }} stored
 * @param {string} viewKey vista actual
 * @returns {{ viewKey: string, isHidden: boolean }} `stored` mismo si sigue valiendo
 */
export const visibilityForView = (stored, viewKey) =>
  stored.viewKey === viewKey ? stored : { viewKey, isHidden: false };

/**
 * @param {{ isHidden: boolean, anchorY: number }} state estado anterior;
 *   `anchorY` es la posición desde la que se mide el desplazamiento
 * @param {number} scrollY posición vertical actual de la página
 * @returns {{ isHidden: boolean, anchorY: number }}
 */
export const nextFabState = ({ isHidden, anchorY }, scrollY) => {
  if (scrollY <= ALWAYS_VISIBLE_UNTIL_PX) return { isHidden: false, anchorY: scrollY };
  const moved = scrollY - anchorY;
  if (Math.abs(moved) < DIRECTION_THRESHOLD_PX) return { isHidden, anchorY };
  return { isHidden: moved > 0, anchorY: scrollY };
};
