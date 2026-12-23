// Reglas del botón Atrás (Android y navegador). Funciones puras, sin React ni DOM.
//
// La app tiene "niveles" por encima de Inicio:
//   - estar en una vista que no es Inicio cuenta un nivel (cambiar entre esas
//     vistas no suma niveles), y
//   - cada capa abierta (modal, selector a pantalla completa) cuenta uno más.
// Atrás baja un nivel por vez; en el nivel 0 sale de la app.
//
// El historial del navegador refleja esos niveles: una entrada por nivel, marcada
// con su profundidad en `history.state`. La URL nunca cambia.

export const ROOT_VIEW = 'dashboard';

export const BACK_ACTION = Object.freeze({
  CLOSE_OVERLAY: 'close-overlay',
  GO_HOME: 'go-home',
  EXIT: 'exit',
});

export const HISTORY_PLAN = Object.freeze({
  NONE: 'none',
  PUSH: 'push',
  GO: 'go',
});

// Clave de la marca de profundidad dentro de `history.state`.
const DEPTH_KEY = 'finanzasBackDepth';

/**
 * Niveles abiertos por encima de Inicio.
 * @param {{ overlayCount: number, currentView: string }} app
 * @returns {number}
 */
export function depthOf({ overlayCount, currentView }) {
  return (currentView === ROOT_VIEW ? 0 : 1) + overlayCount;
}

/**
 * Qué hace Atrás según lo que está abierto: cierra la capa de más arriba, vuelve
 * a Inicio o sale de la app.
 * @param {{ overlayCount: number, currentView: string }} app
 * @returns {'close-overlay' | 'go-home' | 'exit'}
 */
export function decideBackAction({ overlayCount, currentView }) {
  if (overlayCount > 0) return BACK_ACTION.CLOSE_OVERLAY;
  if (currentView !== ROOT_VIEW) return BACK_ACTION.GO_HOME;
  return BACK_ACTION.EXIT;
}

/**
 * Profundidad marcada en una entrada del historial. Una entrada sin marca (la
 * primera de la página) o con una marca inválida es Inicio: 0.
 * @param {unknown} state valor de `history.state` o de `popstate.state`
 * @returns {number}
 */
export function depthFromState(state) {
  const depth = state !== null && typeof state === 'object' ? state[DEPTH_KEY] : undefined;
  return Number.isInteger(depth) && depth > 0 ? depth : 0;
}

/**
 * @param {number} depth
 * @returns {object} estado para `pushState`/`replaceState`
 */
export function stateForDepth(depth) {
  return { [DEPTH_KEY]: depth };
}

/**
 * Cómo dejar el historial a la altura de la app:
 * - faltan entradas: agregarlas (`depths` trae la marca de cada una);
 * - sobran (algo se cerró desde la propia interfaz): retroceder `delta`;
 * - coincide: nada.
 * @param {{ historyDepth: number, appDepth: number }} levels
 * @returns {{ type: 'none' } | { type: 'push', depths: number[] } | { type: 'go', delta: number }}
 */
export function planHistorySync({ historyDepth, appDepth }) {
  if (historyDepth < appDepth) {
    const depths = Array.from({ length: appDepth - historyDepth }, (_, index) => historyDepth + index + 1);
    return { type: HISTORY_PLAN.PUSH, depths };
  }
  if (historyDepth > appDepth) return { type: HISTORY_PLAN.GO, delta: appDepth - historyDepth };
  return { type: HISTORY_PLAN.NONE };
}

/**
 * Qué cerrar cuando el historial ya se movió a `targetDepth` (el usuario tocó
 * Atrás en el navegador): primero las capas, de arriba hacia abajo, y recién
 * después la vista. Si el historial quedó a la altura de la app o más arriba
 * (Adelante), no se cierra nada: las capas no se pueden reabrir.
 * @param {{ targetDepth: number, overlayCount: number, currentView: string }} input
 * @returns {{ overlaysToClose: number, shouldGoHome: boolean }}
 */
export function planPopState({ targetDepth, overlayCount, currentView }) {
  const levelsToClose = Math.max(0, depthOf({ overlayCount, currentView }) - targetDepth);
  const overlaysToClose = Math.min(overlayCount, levelsToClose);
  return { overlaysToClose, shouldGoHome: levelsToClose > overlaysToClose };
}
