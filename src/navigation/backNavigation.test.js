import { describe, it, expect, vi } from 'vitest';
import { NEXT_TURN_MS, SETTLE_MS, TRAVERSAL_TIMEOUT_MS, createBackNavigation } from './backNavigation';
import { BACK_ACTION, ROOT_VIEW, depthFromState, stateForDepth } from './backStack';

// Navegador de mentira. Como en uno real, `pushState` y `replaceState` son
// inmediatos y `go()` es asíncrono: el historial se mueve y avisa con `popstate`
// recién en `deliverTraversals()`. Las tareas diferidas y los temporizadores
// tampoco corren solos: los tests deciden cuándo.
const createFakeBrowser = ({ initialDepths = [0] } = {}) => {
  let entries = initialDepths.map((depth) => (depth === 0 ? null : stateForDepth(depth)));
  let index = entries.length - 1;
  let listeners = [];
  let deferred = [];
  let timers = [];
  let pendingDeltas = [];
  let nextTimerId = 1;
  const calls = [];

  const history = {
    get state() {
      return entries[index];
    },
    pushState(state) {
      calls.push(`push ${depthFromState(state)}`);
      entries = [...entries.slice(0, index + 1), state];
      index += 1;
    },
    replaceState(state) {
      calls.push(`replace ${depthFromState(state)}`);
      entries = entries.map((entry, position) => (position === index ? state : entry));
    },
    go(delta) {
      calls.push(`go ${delta}`);
      pendingDeltas = [...pendingDeltas, delta];
    },
  };

  const flush = () => {
    while (deferred.length > 0) {
      const [task, ...rest] = deferred;
      deferred = rest;
      task();
    }
  };

  const traverse = (delta) => {
    const target = index + delta;
    // Fuera de rango el navegador no hace nada: ni se mueve ni avisa.
    if (target < 0 || target >= entries.length) return;
    index = target;
    listeners.forEach((listener) => listener({ state: entries[index] }));
    flush();
  };

  return {
    env: {
      getHistory: () => history,
      onPopState: (listener) => {
        listeners = [...listeners, listener];
        return () => {
          listeners = listeners.filter((item) => item !== listener);
        };
      },
      defer: (task) => {
        deferred = [...deferred, task];
      },
      setTimer: (task, delayMs) => {
        const id = nextTimerId;
        nextTimerId += 1;
        timers = [...timers, { id, task, delayMs }];
        return id;
      },
      clearTimer: (id) => {
        timers = timers.filter((timer) => timer.id !== id);
      },
    },
    calls,
    flush,
    // Profundidad marcada en cada entrada, y cuál es la actual.
    depths: () => entries.map(depthFromState),
    position: () => index,
    deliverTraversals: () => {
      while (pendingDeltas.length > 0) {
        const [delta, ...rest] = pendingDeltas;
        pendingDeltas = rest;
        traverse(delta);
      }
    },
    // Los `go()` pendientes nunca llegan (el navegador los descartó).
    dropTraversals: () => {
      pendingDeltas = [];
    },
    // El usuario toca Atrás o Adelante en el navegador.
    userTraverse: (delta) => traverse(delta),
    pendingTimerDelays: () => timers.map((timer) => timer.delayMs),
    runTimers: (delayMs) => {
      const due = timers.filter((timer) => timer.delayMs === delayMs);
      timers = timers.filter((timer) => timer.delayMs !== delayMs);
      due.forEach((timer) => timer.task());
      flush();
    },
  };
};

// Arranca la navegación como lo hace la app: la vista vive en el "componente".
const startApp = (browser) => {
  const navigation = createBackNavigation(browser.env);
  const app = { view: ROOT_VIEW };
  const stop = navigation.start({
    onViewChange: (view) => {
      app.view = view;
    },
  });
  browser.flush();
  const goTo = (view) => {
    app.view = view;
    navigation.setView(view);
    browser.flush();
  };
  return { navigation, app, stop, goTo };
};

// Una capa como las de la app: cuando le piden cerrarse, su componente se
// desmonta y la borra. Con `refuses` ignora el pedido (formulario guardando).
const openOverlay = (navigation, browser, { refuses = false } = {}) => {
  const overlay = { isOpen: true, closeRequests: 0, refuses };
  const unregister = navigation.registerOverlay(() => {
    overlay.closeRequests += 1;
    if (!overlay.refuses) overlay.closeFromUi();
  });
  overlay.closeFromUi = () => {
    if (!overlay.isOpen) return;
    overlay.isOpen = false;
    unregister();
  };
  browser.flush();
  return overlay;
};

describe('el historial sigue a la app', () => {
  it('abrir una capa agrega una entrada', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);

    openOverlay(navigation, browser);

    expect(browser.calls).toEqual(['push 1']);
    expect(browser.depths()).toEqual([0, 1]);
  });

  it('una capa abierta desde otra agrega una entrada más', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);

    openOverlay(navigation, browser);
    openOverlay(navigation, browser);

    expect(browser.depths()).toEqual([0, 1, 2]);
  });

  it('el doble montaje de StrictMode (montar, desmontar, montar) deja una sola entrada', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);

    const unregisterFirstMount = navigation.registerOverlay(() => {});
    unregisterFirstMount();
    navigation.registerOverlay(() => {});
    browser.flush();

    expect(browser.calls).toEqual(['push 1']);
  });

  it('después de detenerla ya no reacciona al historial', () => {
    const browser = createFakeBrowser();
    const { app, stop, goTo } = startApp(browser);
    goTo('accounts');

    stop();
    browser.userTraverse(-1);

    expect(app.view).toBe('accounts');
  });

  it('iniciar, detener e iniciar de nuevo (StrictMode) deja un solo oyente, el último', () => {
    const browser = createFakeBrowser();
    const navigation = createBackNavigation(browser.env);
    const firstMount = vi.fn();
    const secondMount = vi.fn();
    const stopFirstMount = navigation.start({ onViewChange: firstMount });
    stopFirstMount();
    navigation.start({ onViewChange: secondMount });
    navigation.setView('accounts');
    browser.flush();

    browser.userTraverse(-1);

    expect(firstMount).not.toHaveBeenCalled();
    expect(secondMount).toHaveBeenCalledTimes(1);
    expect(secondMount).toHaveBeenCalledWith(ROOT_VIEW);
  });

  it('cerrar una capa desde su interfaz retrocede el historial sin cerrar nada más', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('accounts');
    const modal = openOverlay(navigation, browser);

    modal.closeFromUi();
    browser.flush();
    browser.deliverTraversals();

    expect(browser.calls).toEqual(['push 1', 'push 2', 'go -1']);
    expect(browser.position()).toBe(1);
    expect(app.view).toBe('accounts');
    expect(modal.closeRequests).toBe(0);
  });

  it('después de cerrar con la X, el siguiente Atrás vuelve a Inicio', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('accounts');
    openOverlay(navigation, browser).closeFromUi();
    browser.flush();
    browser.deliverTraversals();

    browser.userTraverse(-1);

    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.position()).toBe(0);
  });

  it('pasar de Inicio a otra vista agrega una entrada; cambiar entre vistas no', () => {
    const browser = createFakeBrowser();
    const { goTo } = startApp(browser);

    goTo('transactions');
    goTo('accounts');
    goTo('settings');

    expect(browser.calls).toEqual(['push 1']);
    expect(browser.depths()).toEqual([0, 1]);
  });

  it('volver a Inicio desde la barra de navegación retrocede el historial', () => {
    const browser = createFakeBrowser();
    const { app, goTo } = startApp(browser);
    goTo('loans');

    goTo(ROOT_VIEW);
    browser.deliverTraversals();

    expect(browser.calls).toEqual(['push 1', 'go -1']);
    expect(browser.position()).toBe(0);
    expect(app.view).toBe(ROOT_VIEW);
  });

  it('cambiar de vista con un modal abierto (la barra queda a la vista) retrocede una sola entrada', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('accounts');
    const modal = openOverlay(navigation, browser);

    // La vista nueva desmonta el modal de la anterior en el mismo render.
    modal.closeFromUi();
    goTo('loans');
    browser.deliverTraversals();

    expect(browser.calls).toEqual(['push 1', 'push 2', 'go -1']);
    expect(browser.position()).toBe(1);
    expect(app.view).toBe('loans');
  });

  it('una capa abierta mientras el historial retrocede no se cierra sola y recibe su entrada después', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    openOverlay(navigation, browser).closeFromUi();
    browser.flush();

    // Se abre otra capa antes de que el navegador termine de retroceder: no se
    // agrega su entrada todavía (quedaría mezclada con el retroceso).
    const reopened = openOverlay(navigation, browser);
    expect(browser.calls).toEqual(['push 1', 'go -1']);

    browser.deliverTraversals();
    expect(reopened.isOpen).toBe(true);
    expect(reopened.closeRequests).toBe(0);
    expect(browser.calls).toEqual(['push 1', 'go -1', 'push 1']);
    expect(browser.position()).toBe(1);
  });

  it('tras recargar la página con el historial más arriba, vuelve a la raíz', () => {
    const browser = createFakeBrowser({ initialDepths: [0, 1, 2] });
    const { app } = startApp(browser);

    browser.deliverTraversals();

    expect(browser.calls).toEqual(['go -2']);
    expect(browser.position()).toBe(0);
    expect(app.view).toBe(ROOT_VIEW);
  });

  it('un retroceso que el navegador descarta no deja el historial bloqueado', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    openOverlay(navigation, browser).closeFromUi();
    browser.flush();
    browser.dropTraversals();

    browser.runTimers(TRAVERSAL_TIMEOUT_MS);
    expect(browser.calls).toEqual(['push 1', 'go -1', 'replace 0']);

    // Sigue funcionando: la próxima capa vuelve a tener su entrada.
    openOverlay(navigation, browser);
    expect(browser.calls).toEqual(['push 1', 'go -1', 'replace 0', 'push 1']);
  });

  it('un retroceso que termina a tiempo cancela su temporizador', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    openOverlay(navigation, browser).closeFromUi();
    browser.flush();
    expect(browser.pendingTimerDelays()).toEqual([TRAVERSAL_TIMEOUT_MS]);

    browser.deliverTraversals();

    expect(browser.pendingTimerDelays()).toEqual([]);
  });
});

describe('Atrás del navegador', () => {
  it('con un modal abierto lo cierra y se queda en la vista', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('transactions');
    const modal = openOverlay(navigation, browser);

    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);

    expect(modal.isOpen).toBe(false);
    expect(app.view).toBe('transactions');
    // El historial ya estaba en su lugar: no hace falta tocarlo.
    expect(browser.calls).toEqual(['push 1', 'push 2']);
    expect(browser.position()).toBe(1);
  });

  it('con un selector abierto sobre un modal cierra solo el selector', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const modal = openOverlay(navigation, browser);
    const picker = openOverlay(navigation, browser);

    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);

    expect(picker.isOpen).toBe(false);
    expect(modal.isOpen).toBe(true);
    expect(modal.closeRequests).toBe(0);

    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);

    expect(modal.isOpen).toBe(false);
    expect(browser.position()).toBe(0);
  });

  it('en una vista que no es Inicio vuelve a Inicio', () => {
    const browser = createFakeBrowser();
    const { app, goTo } = startApp(browser);
    goTo('categories');

    browser.userTraverse(-1);

    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.calls).toEqual(['push 1']);
  });

  it('un salto de varios niveles cierra todas las capas y vuelve a Inicio', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('transactions');
    const modal = openOverlay(navigation, browser);
    const picker = openOverlay(navigation, browser);

    browser.userTraverse(-3);
    browser.runTimers(SETTLE_MS);

    expect(picker.isOpen).toBe(false);
    expect(modal.isOpen).toBe(false);
    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.calls).toEqual(['push 1', 'push 2', 'push 3']);
  });

  it('las capas se cierran de arriba hacia abajo', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const order = [];
    navigation.registerOverlay(() => order.push('modal'));
    navigation.registerOverlay(() => order.push('selector'));
    browser.flush();

    browser.userTraverse(-2);

    expect(order).toEqual(['selector', 'modal']);
  });

  it('si la capa se niega a cerrarse (está guardando), recupera su entrada', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('loans');
    const modal = openOverlay(navigation, browser, { refuses: true });

    browser.userTraverse(-1);
    expect(modal.closeRequests).toBe(1);
    // Mientras se espera a React no se toca el historial.
    expect(browser.calls).toEqual(['push 1', 'push 2']);

    browser.runTimers(SETTLE_MS);
    expect(modal.isOpen).toBe(true);
    expect(app.view).toBe('loans');
    expect(browser.calls).toEqual(['push 1', 'push 2', 'push 2']);
    expect(browser.position()).toBe(2);

    // Cuando termina de guardar, Atrás la cierra normalmente.
    modal.refuses = false;
    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);
    expect(modal.isOpen).toBe(false);
    expect(browser.position()).toBe(1);
  });

  it('dos Atrás seguidos con una capa que se niega no cambian de vista', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('loans');
    const modal = openOverlay(navigation, browser, { refuses: true });

    // El segundo Atrás llega antes de que termine la espera del primero.
    browser.userTraverse(-1);
    browser.userTraverse(-1);
    expect(browser.position()).toBe(0);
    browser.runTimers(SETTLE_MS);

    // Volver a Inicio desmontaría el formulario que está guardando.
    expect(modal.isOpen).toBe(true);
    expect(app.view).toBe('loans');
    expect(browser.calls).toEqual(['push 1', 'push 2', 'push 1', 'push 2']);
    expect(browser.position()).toBe(2);
  });

  it('un salto hasta la raíz con una capa que se niega tampoco cambia de vista', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('loans');
    const modal = openOverlay(navigation, browser, { refuses: true });

    browser.userTraverse(-2);
    browser.runTimers(SETTLE_MS);

    expect(modal.closeRequests).toBe(1);
    expect(modal.isOpen).toBe(true);
    expect(app.view).toBe('loans');
    expect(browser.position()).toBe(2);
  });

  it('dos Atrás seguidos con una capa que sí se cierra llegan a Inicio', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('accounts');
    const modal = openOverlay(navigation, browser);

    browser.userTraverse(-1);
    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);

    expect(modal.isOpen).toBe(false);
    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.calls).toEqual(['push 1', 'push 2']);
    expect(browser.position()).toBe(0);
  });

  it('una capa que tarda en desmontarse no genera entradas de más', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    let unregister = null;
    const requestClose = vi.fn();
    unregister = navigation.registerOverlay(requestClose);
    browser.flush();

    browser.userTraverse(-1);
    expect(requestClose).toHaveBeenCalledTimes(1);
    // React desmonta la capa un momento después del pedido.
    unregister();
    browser.flush();
    browser.runTimers(SETTLE_MS);

    expect(browser.calls).toEqual(['push 1']);
    expect(browser.position()).toBe(0);
  });

  it('Adelante no reabre nada: el historial vuelve a la altura de la app', () => {
    const browser = createFakeBrowser();
    const { navigation, app } = startApp(browser);
    const modal = openOverlay(navigation, browser);
    browser.userTraverse(-1);
    browser.runTimers(SETTLE_MS);

    browser.userTraverse(1);
    browser.deliverTraversals();

    expect(modal.isOpen).toBe(false);
    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.calls).toEqual(['push 1', 'go -1']);
    expect(browser.position()).toBe(0);
  });

  it('si cerrar una capa falla, el error se ve y el historial igual se acomoda', () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    navigation.registerOverlay(() => {
      throw new Error('onClose roto');
    });
    browser.flush();

    expect(() => browser.userTraverse(-1)).toThrow('onClose roto');

    // La capa sigue abierta: después de la espera recupera su entrada.
    browser.runTimers(SETTLE_MS);
    expect(browser.calls).toEqual(['push 1', 'push 1']);
  });
});

describe('Atrás de Android', () => {
  it('baja de a un nivel: selector, modal, Inicio y recién entonces salir', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('transactions');
    const modal = openOverlay(navigation, browser);
    const picker = openOverlay(navigation, browser);
    const settle = () => {
      browser.flush();
      browser.deliverTraversals();
    };

    expect(navigation.handleBack()).toBe(BACK_ACTION.CLOSE_OVERLAY);
    settle();
    expect([picker.isOpen, modal.isOpen, app.view]).toEqual([false, true, 'transactions']);

    expect(navigation.handleBack()).toBe(BACK_ACTION.CLOSE_OVERLAY);
    settle();
    expect([modal.isOpen, app.view]).toEqual([false, 'transactions']);

    expect(navigation.handleBack()).toBe(BACK_ACTION.GO_HOME);
    settle();
    expect(app.view).toBe(ROOT_VIEW);

    expect(navigation.handleBack()).toBe(BACK_ACTION.EXIT);
    settle();
    expect(app.view).toBe(ROOT_VIEW);

    // El historial del WebView bajó junto con la app, sin entradas sueltas.
    expect(browser.calls).toEqual(['push 1', 'push 2', 'push 3', 'go -1', 'go -1', 'go -1']);
    expect(browser.position()).toBe(0);
  });

  it('una capa que se niega a cerrarse no cambia nada, ni en la app ni en el historial', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('loans');
    const modal = openOverlay(navigation, browser, { refuses: true });

    expect(navigation.handleBack()).toBe(BACK_ACTION.CLOSE_OVERLAY);
    expect(navigation.handleBack()).toBe(BACK_ACTION.CLOSE_OVERLAY);
    browser.flush();

    expect(modal.closeRequests).toBe(2);
    expect(modal.isOpen).toBe(true);
    expect(app.view).toBe('loans');
    expect(browser.calls).toEqual(['push 1', 'push 2']);
  });

  it('dos toques seguidos, antes de que el historial termine de retroceder, bajan dos niveles', () => {
    const browser = createFakeBrowser();
    const { navigation, app, goTo } = startApp(browser);
    goTo('accounts');
    const modal = openOverlay(navigation, browser);

    navigation.handleBack();
    browser.flush();
    navigation.handleBack();
    browser.flush();
    browser.deliverTraversals();

    expect(modal.isOpen).toBe(false);
    expect(app.view).toBe(ROOT_VIEW);
    expect(browser.calls).toEqual(['push 1', 'push 2', 'go -1', 'go -1']);
    expect(browser.position()).toBe(0);
  });
});

describe('esperar a que el historial quede quieto (antes de recargar la página)', () => {
  // Como en la app: se pide esperar y recién después corre el turno siguiente.
  const waitUntilSettled = (navigation) => {
    const state = { isSettled: false };
    navigation.whenSettled().then(() => {
      state.isSettled = true;
    });
    return state;
  };
  // Deja correr las promesas pendientes.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('sin nada en curso, se cumple en el turno siguiente', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);

    const waiting = waitUntilSettled(navigation);
    await tick();
    expect(waiting.isSettled).toBe(false);

    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(waiting.isSettled).toBe(true);
  });

  it('con una capa recién cerrada espera a que el historial termine de retroceder', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const dialog = openOverlay(navigation, browser);

    // El diálogo se cierra desde su botón y enseguida se pide recargar.
    dialog.closeFromUi();
    const waiting = waitUntilSettled(navigation);
    browser.flush();
    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(browser.calls).toEqual(['push 1', 'go -1']);
    expect(waiting.isSettled).toBe(false);

    browser.deliverTraversals();
    await tick();
    expect(waiting.isSettled).toBe(true);
    expect(browser.position()).toBe(0);
  });

  it('si el pedido llega antes de que la capa se desmonte, igual espera al retroceso', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const dialog = openOverlay(navigation, browser);

    const waiting = waitUntilSettled(navigation);
    dialog.closeFromUi();
    browser.flush();
    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(waiting.isSettled).toBe(false);

    browser.deliverTraversals();
    await tick();
    expect(waiting.isSettled).toBe(true);
  });

  it('si el retroceso se pierde, se cumple cuando se lo da por perdido', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const dialog = openOverlay(navigation, browser);

    dialog.closeFromUi();
    const waiting = waitUntilSettled(navigation);
    browser.flush();
    browser.runTimers(NEXT_TURN_MS);
    browser.dropTraversals();
    await tick();
    expect(waiting.isSettled).toBe(false);

    browser.runTimers(TRAVERSAL_TIMEOUT_MS);
    await tick();
    expect(waiting.isSettled).toBe(true);
  });

  it('cuando el que cierra la capa es Atrás, espera a que React termine de cerrarla', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    openOverlay(navigation, browser);

    browser.userTraverse(-1);
    const waiting = waitUntilSettled(navigation);
    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(waiting.isSettled).toBe(false);

    browser.runTimers(SETTLE_MS);
    await tick();
    expect(waiting.isSettled).toBe(true);
  });

  it('avisa a todos los que esperan', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);
    const dialog = openOverlay(navigation, browser);
    const listener = vi.fn();

    dialog.closeFromUi();
    navigation.whenSettled().then(listener);
    navigation.whenSettled().then(listener);
    browser.flush();
    browser.runTimers(NEXT_TURN_MS);
    browser.deliverTraversals();
    await tick();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('un pedido nuevo, con el historial otra vez en movimiento, vuelve a esperar', async () => {
    const browser = createFakeBrowser();
    const { navigation } = startApp(browser);

    const first = waitUntilSettled(navigation);
    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(first.isSettled).toBe(true);

    openOverlay(navigation, browser).closeFromUi();
    const second = waitUntilSettled(navigation);
    browser.flush();
    browser.runTimers(NEXT_TURN_MS);
    await tick();
    expect(second.isSettled).toBe(false);

    browser.deliverTraversals();
    await tick();
    expect(second.isSettled).toBe(true);
  });
});
