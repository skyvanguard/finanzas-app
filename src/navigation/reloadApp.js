import { backNavigation } from './backNavigation';

/**
 * Recarga la app completa: después de importar un backup o de borrar los
 * movimientos, todo lo que está en memoria quedó viejo.
 *
 * Espera a que el historial quede quieto. El aviso o la confirmación que se
 * acaba de cerrar retrocede una entrada del historial, y un retroceso en curso
 * cancela la recarga: la app seguiría mostrando los datos anteriores.
 * @returns {Promise<void>}
 */
export const reloadApp = async () => {
  await backNavigation.whenSettled();
  window.location.reload();
};
