import { describe, it, expect } from 'vitest';
import { INITIAL_FAB_STATE, nextFabState, visibilityForView } from './fabVisibility';

// Simula el desplazamiento posición por posición, como llegan los eventos de scroll.
const scrollThrough = (positions, start = INITIAL_FAB_STATE) => positions.reduce(nextFabState, start);

describe('botón flotante según el desplazamiento', () => {
  it('al abrir la pantalla se ve', () => {
    expect(INITIAL_FAB_STATE.isHidden).toBe(false);
  });

  it('se esconde al bajar por la lista', () => {
    expect(scrollThrough([20, 60, 120, 200]).isHidden).toBe(true);
  });

  it('vuelve a verse al subir', () => {
    const scrolledDown = scrollThrough([100, 300, 600]);
    expect(scrolledDown.isHidden).toBe(true);
    expect(scrollThrough([570, 540], scrolledDown).isHidden).toBe(false);
  });

  it('cerca del principio de la página siempre se ve', () => {
    expect(scrollThrough([10, 30, 48]).isHidden).toBe(false);
    const scrolledDown = scrollThrough([100, 300]);
    expect(nextFabState(scrolledDown, 40).isHidden).toBe(false);
  });

  it('un movimiento mínimo del dedo no lo cambia de estado', () => {
    const scrolledDown = scrollThrough([100, 300]);
    expect(scrollThrough([295, 292, 290], scrolledDown).isHidden).toBe(true);

    const scrolledUp = scrollThrough([280, 250], scrolledDown);
    expect(scrolledUp.isHidden).toBe(false);
    expect(scrollThrough([255, 258, 260], scrolledUp).isHidden).toBe(false);
  });

  it('varios movimientos chicos seguidos en la misma dirección sí cuentan', () => {
    const scrolledDown = scrollThrough([100, 300]);
    expect(scrollThrough([296, 292, 288, 284], scrolledDown).isHidden).toBe(false);
  });

  it('no modifica el estado que recibe', () => {
    const state = Object.freeze({ isHidden: false, anchorY: 100 });
    expect(nextFabState(state, 400)).toEqual({ isHidden: true, anchorY: 400 });
  });
});

describe('botón flotante al cambiar de vista', () => {
  const hiddenInHistory = Object.freeze({ viewKey: 'transactions', isHidden: true });

  it('en la misma vista conserva lo anotado, sin crear otro objeto', () => {
    expect(visibilityForView(hiddenInHistory, 'transactions')).toBe(hiddenInHistory);
  });

  it('al pasar a otra vista se ve', () => {
    expect(visibilityForView(hiddenInHistory, 'dashboard')).toEqual({ viewKey: 'dashboard', isHidden: false });
  });

  it('al volver a la vista donde estaba escondido, también se ve', () => {
    const inDashboard = visibilityForView(hiddenInHistory, 'dashboard');
    expect(visibilityForView(inDashboard, 'transactions')).toEqual({ viewKey: 'transactions', isHidden: false });
  });
});
