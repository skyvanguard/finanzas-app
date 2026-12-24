import { useEffect, useState } from 'react';
import { INITIAL_FAB_STATE, nextFabState, visibilityForView } from './fabVisibility';

/**
 * Dice si el botón flotante tiene que esconderse, según hacia dónde se desplaza
 * la página (ver `nextFabState`).
 * @param {string} viewKey vista actual; al cambiar de vista el botón vuelve a verse
 * @returns {boolean}
 */
export function useHideOnScroll(viewKey) {
  const [stored, setStored] = useState({ viewKey, isHidden: false });
  // Al cambiar de vista se descarta lo anotado en la anterior. Se ajusta durante
  // el render, como pide React para un estado que depende de una prop.
  const current = visibilityForView(stored, viewKey);
  if (current !== stored) setStored(current);

  useEffect(() => {
    let state = { ...INITIAL_FAB_STATE, anchorY: window.scrollY };
    const handleScroll = () => {
      const next = nextFabState(state, window.scrollY);
      if (next.isHidden !== state.isHidden) setStored({ viewKey, isHidden: next.isHidden });
      state = next;
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [viewKey]);

  return current.isHidden;
}
