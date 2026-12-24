// Mantiene la app y el historial del navegador a la misma altura, para que Atrás
// (botón del navegador, gesto o botón de Android) baje un nivel por vez.
//
// La app es la que manda: las capas se anotan al abrirse y se borran al cerrarse,
// y después de cada cambio se compara su profundidad con la del historial
// (`syncHistory`). Nunca se toca el historial directamente al montar o desmontar
// un componente: se compara una sola vez, cuando React terminó. Así el doble
// montaje de StrictMode (montar, desmontar, montar) deja una sola entrada, y nunca
// se agrega una entrada mientras hay un retroceso en curso.
//
// Cuando el que mueve el historial es el usuario (`popstate` por Atrás), se cierra
// lo que haya quedado por encima de la entrada actual. Cerrar una capa es un
// pedido: puede negarse (un formulario que está guardando), y entonces se le
// repone su entrada. El `popstate` de un retroceso pedido por la propia app solo
// confirma que terminó: nunca cierra nada.
import {
  BACK_ACTION,
  HISTORY_PLAN,
  ROOT_VIEW,
  decideBackAction,
  depthFromState,
  depthOf,
  planHistorySync,
  planPopState,
  stateForDepth,
} from './backStack';

// Margen para que React desmonte las capas que Atrás pidió cerrar antes de volver
// a comparar la app con el historial.
export const SETTLE_MS = 150;
// Un retroceso propio (`history.go`) que no avisa en este tiempo se da por perdido.
export const TRAVERSAL_TIMEOUT_MS = 1000;
// Un turno del navegador: alcanza para que React desmonte la capa recién cerrada.
export const NEXT_TURN_MS = 0;

/**
 * @param {{
 *   getHistory: () => Pick<History, 'state' | 'pushState' | 'replaceState' | 'go'>,
 *   onPopState: (listener: (event: { state: unknown }) => void) => () => void,
 *   defer: (task: () => void) => void,
 *   setTimer: (task: () => void, delayMs: number) => unknown,
 *   clearTimer: (timerId: unknown) => void,
 * }} env acceso al navegador; en los tests se reemplaza por dobles
 */
export function createBackNavigation(env) {
  // Capas abiertas, en orden de apertura: la última es la de más arriba.
  let overlays = [];
  let view = ROOT_VIEW;
  let notifyViewChange = null;
  let isSyncQueued = false;
  // Distinto de null mientras hay un `history.go()` propio sin terminar.
  let traversalTimer = null;
  // Distinto de null mientras se espera que React cierre lo que pidió Atrás.
  let settleTimer = null;
  // Quienes esperan a que el historial quede quieto (`whenSettled`).
  let settledWaiters = [];

  const appState = () => ({ overlayCount: overlays.length, currentView: view });

  const isSettled = () => !isSyncQueued && traversalTimer === null && settleTimer === null;

  const notifyIfSettled = () => {
    if (settledWaiters.length === 0 || !isSettled()) return;
    const waiters = settledWaiters;
    settledWaiters = [];
    waiters.forEach((resolve) => resolve());
  };

  const alignHistory = ({ canTraverse = true } = {}) => {
    // Con un retroceso en curso, o con capas a medio cerrar, todavía no se sabe
    // dónde van a quedar el historial y la app: se compara cuando terminen.
    if (traversalTimer !== null || settleTimer !== null) return;

    const history = env.getHistory();
    const appDepth = depthOf(appState());
    const plan = planHistorySync({ historyDepth: depthFromState(history.state), appDepth });

    if (plan.type === HISTORY_PLAN.PUSH) {
      plan.depths.forEach((depth) => history.pushState(stateForDepth(depth), ''));
      return;
    }
    if (plan.type !== HISTORY_PLAN.GO) return;
    if (!canTraverse) {
      // El retroceso anterior se perdió: en vez de insistir, la entrada actual
      // pasa a valer la profundidad real de la app.
      history.replaceState(stateForDepth(appDepth), '');
      return;
    }
    traversalTimer = env.setTimer(handleLostTraversal, TRAVERSAL_TIMEOUT_MS);
    history.go(plan.delta);
  };

  // Toda comparación pasa por acá: es el único momento en que el historial
  // puede haber quedado quieto.
  const syncHistory = (options) => {
    alignHistory(options);
    notifyIfSettled();
  };

  // Varios cambios seguidos (por ejemplo el doble montaje de StrictMode) se
  // resuelven con una sola comparación, cuando ya terminaron todos.
  const queueSync = () => {
    if (isSyncQueued) return;
    isSyncQueued = true;
    env.defer(() => {
      isSyncQueued = false;
      syncHistory();
    });
  };

  function handleLostTraversal() {
    traversalTimer = null;
    syncHistory({ canTraverse: false });
  }

  const clearTraversal = () => {
    if (traversalTimer === null) return;
    env.clearTimer(traversalTimer);
    traversalTimer = null;
  };

  // Pide cerrar las `count` capas de más arriba, empezando por la última. La capa
  // sigue anotada hasta que su componente se desmonta: si se niega, sigue contando.
  const requestCloseTop = (count) => {
    overlays
      .slice(overlays.length - count)
      .reverse()
      .forEach((overlay) => overlay.close());
  };

  const changeView = (nextView) => {
    view = nextView;
    if (notifyViewChange) notifyViewChange(nextView);
  };

  // Qué cerrar para que la app quede a la altura de una entrada del historial.
  const planForDepth = (targetDepth) => planPopState({ targetDepth, ...appState() });

  // Pasó el margen: las capas que Atrás pidió cerrar ya se desmontaron, o se negaron.
  const finishUserTraversal = () => {
    settleTimer = null;
    const { overlaysToClose, shouldGoHome } = planForDepth(depthFromState(env.getHistory().state));
    // Con una capa que se negó no se cambia de vista: eso desmontaría su formulario
    // en pleno guardado. `syncHistory` le repone las entradas que perdió.
    if (overlaysToClose === 0 && shouldGoHome) changeView(ROOT_VIEW);
    syncHistory();
  };

  const waitForSettle = () => {
    if (settleTimer !== null) env.clearTimer(settleTimer);
    settleTimer = env.setTimer(finishUserTraversal, SETTLE_MS);
  };

  // El historial ya se movió.
  const handlePopState = (event) => {
    if (traversalTimer !== null) {
      // Es el aviso de un retroceso propio: la app ya está donde quería, así que no
      // se cierra nada. Si no, una capa abierta mientras el navegador retrocedía
      // (o remontada por StrictMode) se cerraría sola. Solo falta volver a comparar.
      clearTraversal();
      queueSync();
      return;
    }

    // Atrás o Adelante del navegador: se cierra lo que quedó por encima.
    const { overlaysToClose, shouldGoHome } = planForDepth(depthFromState(event.state));
    if (overlaysToClose > 0) {
      // Primero las capas. Si además hay que volver a Inicio, se decide cuando React
      // terminó de cerrarlas (`finishUserTraversal`).
      try {
        requestCloseTop(overlaysToClose);
      } finally {
        waitForSettle();
      }
      return;
    }
    if (shouldGoHome) changeView(ROOT_VIEW);
    // Sin capas no hay que esperar a React: se compara ya (por ejemplo, para
    // deshacer un Adelante).
    queueSync();
  };

  return {
    /**
     * Empieza a escuchar el historial. `onViewChange(view)` se llama cuando Atrás
     * cambia de vista. Devuelve la función para dejar de escuchar.
     * @param {{ onViewChange: (view: string) => void }} handlers
     * @returns {() => void}
     */
    start({ onViewChange }) {
      notifyViewChange = onViewChange;
      const stopListening = env.onPopState(handlePopState);
      // Tras recargar la página el historial puede haber quedado más arriba que la app.
      queueSync();
      return () => {
        stopListening();
        notifyViewChange = null;
      };
    },

    /**
     * La app cambió de vista (barra de navegación).
     * @param {string} nextView
     */
    setView(nextView) {
      if (nextView === view) return;
      view = nextView;
      queueSync();
    },

    /**
     * Anota una capa abierta. `close` pide cerrarla (puede no hacerlo). Devuelve la
     * función para borrarla, que se llama cuando la capa deja de mostrarse.
     * @param {() => void} close
     * @returns {() => void}
     */
    registerOverlay(close) {
      const overlay = { close };
      overlays = [...overlays, overlay];
      queueSync();
      return () => {
        overlays = overlays.filter((item) => item !== overlay);
        queueSync();
      };
    },

    /**
     * Se cumple cuando el historial quedó a la altura de la app: sin
     * comparaciones pendientes ni retrocesos en curso. Hay que esperarlo antes
     * de recargar la página: cerrar una capa retrocede una entrada, y un
     * retroceso en curso cancela la recarga. Antes de mirar deja pasar un
     * turno, para que React llegue a desmontar la capa que se acaba de cerrar.
     * @returns {Promise<void>}
     */
    whenSettled() {
      return new Promise((resolve) => {
        env.setTimer(() => {
          settledWaiters = [...settledWaiters, resolve];
          notifyIfSettled();
        }, NEXT_TURN_MS);
      });
    },

    /**
     * Atrás de Android: aplica la acción que corresponde y la devuelve. Con
     * `'exit'` no hace nada: salir de la app le toca a quien llama.
     * @returns {'close-overlay' | 'go-home' | 'exit'}
     */
    handleBack() {
      const action = decideBackAction(appState());
      if (action === BACK_ACTION.CLOSE_OVERLAY) requestCloseTop(1);
      if (action === BACK_ACTION.GO_HOME) {
        changeView(ROOT_VIEW);
        queueSync();
      }
      return action;
    },
  };
}

const browserEnv = {
  getHistory: () => window.history,
  onPopState: (listener) => {
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  },
  defer: (task) => queueMicrotask(task),
  setTimer: (task, delayMs) => setTimeout(task, delayMs),
  clearTimer: (timerId) => clearTimeout(timerId),
};

// Una sola instancia para toda la app: no usa `window` hasta que se la llama.
export const backNavigation = createBackNavigation(browserEnv);
