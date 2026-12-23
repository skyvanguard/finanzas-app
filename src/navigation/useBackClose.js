import { useEffect, useRef } from 'react';
import { backNavigation } from './backNavigation';

/**
 * Mientras `isOpen` sea true, esta capa (modal, selector a pantalla completa)
 * cuenta como un nivel: Atrás la cierra llamando a `onClose`, sin tocar lo que
 * hay debajo. Cerrarla desde su propia interfaz deja el historial en su lugar.
 * @param {boolean} isOpen
 * @param {() => void} onClose
 */
export function useBackClose(isOpen, onClose) {
  // Siempre el `onClose` del último render, sin volver a anotar la capa: anotarla
  // de nuevo la pondría por encima de las que se abrieron después.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!isOpen) return undefined;
    return backNavigation.registerOverlay(() => onCloseRef.current());
  }, [isOpen]);
}
