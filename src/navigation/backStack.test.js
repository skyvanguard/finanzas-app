import { describe, it, expect } from 'vitest';
import {
  BACK_ACTION,
  ROOT_VIEW,
  decideBackAction,
  depthFromState,
  depthOf,
  planHistorySync,
  planPopState,
  stateForDepth,
} from './backStack';

describe('qué hace Atrás', () => {
  it('con una capa abierta cierra la capa, esté en la vista que esté', () => {
    expect(decideBackAction({ overlayCount: 1, currentView: ROOT_VIEW })).toBe(BACK_ACTION.CLOSE_OVERLAY);
    expect(decideBackAction({ overlayCount: 2, currentView: 'accounts' })).toBe(BACK_ACTION.CLOSE_OVERLAY);
  });

  it('sin capas, en una vista que no es Inicio vuelve a Inicio', () => {
    for (const view of ['transactions', 'accounts', 'categories', 'loans', 'settings']) {
      expect(decideBackAction({ overlayCount: 0, currentView: view })).toBe(BACK_ACTION.GO_HOME);
    }
  });

  it('en Inicio sin nada abierto sale de la app', () => {
    expect(decideBackAction({ overlayCount: 0, currentView: ROOT_VIEW })).toBe(BACK_ACTION.EXIT);
  });

  it('tocar Atrás varias veces baja de a un nivel hasta salir', () => {
    // Selector de categoría sobre el modal de movimiento, abiertos desde Historial.
    const steps = [];
    let app = { overlayCount: 2, currentView: 'transactions' };
    while (steps.length < 10) {
      const action = decideBackAction(app);
      steps.push(action);
      if (action === BACK_ACTION.EXIT) break;
      app =
        action === BACK_ACTION.CLOSE_OVERLAY
          ? { ...app, overlayCount: app.overlayCount - 1 }
          : { ...app, currentView: ROOT_VIEW };
    }

    expect(steps).toEqual([
      BACK_ACTION.CLOSE_OVERLAY,
      BACK_ACTION.CLOSE_OVERLAY,
      BACK_ACTION.GO_HOME,
      BACK_ACTION.EXIT,
    ]);
  });
});

describe('niveles por encima de Inicio', () => {
  it('Inicio sin capas es el nivel 0', () => {
    expect(depthOf({ overlayCount: 0, currentView: ROOT_VIEW })).toBe(0);
  });

  it('cualquier otra vista es un solo nivel, sin importar cuál', () => {
    expect(depthOf({ overlayCount: 0, currentView: 'accounts' })).toBe(1);
    expect(depthOf({ overlayCount: 0, currentView: 'settings' })).toBe(1);
  });

  it('cada capa abierta suma un nivel', () => {
    expect(depthOf({ overlayCount: 2, currentView: ROOT_VIEW })).toBe(2);
    expect(depthOf({ overlayCount: 2, currentView: 'transactions' })).toBe(3);
  });
});

describe('marca de profundidad en el historial', () => {
  it('se lee la misma profundidad que se guardó', () => {
    expect(depthFromState(stateForDepth(3))).toBe(3);
  });

  it('una entrada sin marca es Inicio', () => {
    expect(depthFromState(null)).toBe(0);
    expect(depthFromState(undefined)).toBe(0);
    expect(depthFromState({ otraCosa: 5 })).toBe(0);
  });

  it('una marca que no es un entero positivo no se usa', () => {
    const [key] = Object.keys(stateForDepth(1));
    for (const invalid of [-1, 1.5, '2', NaN, Infinity, null, {}]) {
      expect(depthFromState({ [key]: invalid })).toBe(0);
    }
    expect(depthFromState('texto')).toBe(0);
    expect(depthFromState(7)).toBe(0);
  });
});

describe('poner el historial a la altura de la app', () => {
  it('no hace nada si ya coinciden', () => {
    expect(planHistorySync({ historyDepth: 0, appDepth: 0 })).toEqual({ type: 'none' });
    expect(planHistorySync({ historyDepth: 2, appDepth: 2 })).toEqual({ type: 'none' });
  });

  it('agrega una entrada por cada nivel que falta, con su profundidad', () => {
    expect(planHistorySync({ historyDepth: 0, appDepth: 1 })).toEqual({ type: 'push', depths: [1] });
    expect(planHistorySync({ historyDepth: 1, appDepth: 3 })).toEqual({ type: 'push', depths: [2, 3] });
  });

  it('retrocede de una sola vez las entradas que sobran', () => {
    expect(planHistorySync({ historyDepth: 1, appDepth: 0 })).toEqual({ type: 'go', delta: -1 });
    expect(planHistorySync({ historyDepth: 3, appDepth: 1 })).toEqual({ type: 'go', delta: -2 });
  });
});

describe('cuando el historial retrocede', () => {
  it('un nivel: cierra solo la capa de más arriba', () => {
    expect(planPopState({ targetDepth: 2, overlayCount: 2, currentView: 'transactions' })).toEqual({
      overlaysToClose: 1,
      shouldGoHome: false,
    });
  });

  it('con la última capa cerrada se queda en la vista', () => {
    expect(planPopState({ targetDepth: 1, overlayCount: 1, currentView: 'accounts' })).toEqual({
      overlaysToClose: 1,
      shouldGoHome: false,
    });
  });

  it('sin capas, vuelve a Inicio', () => {
    expect(planPopState({ targetDepth: 0, overlayCount: 0, currentView: 'loans' })).toEqual({
      overlaysToClose: 0,
      shouldGoHome: true,
    });
  });

  it('un salto hasta la raíz cierra todas las capas y vuelve a Inicio', () => {
    expect(planPopState({ targetDepth: 0, overlayCount: 2, currentView: 'transactions' })).toEqual({
      overlaysToClose: 2,
      shouldGoHome: true,
    });
  });

  it('una capa abierta sobre Inicio se cierra sin cambiar de vista', () => {
    expect(planPopState({ targetDepth: 0, overlayCount: 1, currentView: ROOT_VIEW })).toEqual({
      overlaysToClose: 1,
      shouldGoHome: false,
    });
  });

  it('si ya está a esa altura (retroceso propio) no cierra nada', () => {
    expect(planPopState({ targetDepth: 1, overlayCount: 0, currentView: 'accounts' })).toEqual({
      overlaysToClose: 0,
      shouldGoHome: false,
    });
  });

  it('Adelante no cierra ni reabre nada', () => {
    expect(planPopState({ targetDepth: 2, overlayCount: 0, currentView: ROOT_VIEW })).toEqual({
      overlaysToClose: 0,
      shouldGoHome: false,
    });
  });
});
