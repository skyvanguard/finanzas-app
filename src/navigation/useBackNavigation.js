import { useEffect } from 'react';
import { nativeBack } from '../platform/nativeBack';
import { backNavigation } from './backNavigation';
import { BACK_ACTION } from './backStack';

/**
 * Conecta la vista activa de la app con Atrás:
 * - con una capa abierta, Atrás cierra solo la de más arriba (ver `useBackClose`);
 * - en cualquier vista que no sea Inicio, vuelve a Inicio;
 * - en Inicio sin nada abierto, sale de la app (Android) o de la página (navegador).
 * @param {string} currentView
 * @param {(view: string) => void} setCurrentView
 */
export function useBackNavigation(currentView, setCurrentView) {
  // Navegador y WebView: Atrás llega como un movimiento del historial.
  useEffect(() => backNavigation.start({ onViewChange: setCurrentView }), [setCurrentView]);

  useEffect(() => {
    backNavigation.setView(currentView);
  }, [currentView]);

  // App Android: Atrás llega por el plugin nativo, y salir hay que pedirlo.
  useEffect(
    () =>
      nativeBack.listen(() => {
        if (backNavigation.handleBack() === BACK_ACTION.EXIT) nativeBack.leaveApp();
      }),
    [],
  );
}
