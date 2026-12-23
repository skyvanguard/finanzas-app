// Botón o gesto Atrás de Android en la app empaquetada con Capacitor.
//
// El plugin App (@capacitor/app 9) registra en la Activity un callback de Atrás
// que está siempre activo. Sin nadie escuchando `backButton`, retrocede el
// historial del WebView si puede y, si no puede, no hace nada: la app nunca se
// cierra con Atrás. Por eso acá se escucha `backButton` (lo que además desactiva
// ese retroceso automático) y se decide en JavaScript, incluido salir de la app.
//
// En el navegador / PWA nada de esto se usa: ahí Atrás llega como `popstate`.
import { Capacitor } from '@capacitor/core';

const BACK_BUTTON_EVENT = 'backButton';

/**
 * `loadApp` entrega el plugin envuelto (`{ App }`), nunca suelto: el plugin es un
 * Proxy que responde a cualquier propiedad, también a `then`, así que devolverlo
 * desde una función async o hacerle `await` deja la promesa colgada para siempre.
 * @param {{
 *   isNative: () => boolean,
 *   loadApp: () => Promise<{ App: object }>,
 *   reportError: (message: string, error: unknown) => void,
 * }} platform
 */
export const createNativeBack = ({ isNative, loadApp, reportError }) => ({
  /**
   * Llama a `onBack` cada vez que el usuario toca Atrás en Android. En el
   * navegador no hace nada. Devuelve la función para dejar de escuchar.
   * @param {() => void} onBack
   * @returns {() => void}
   */
  listen(onBack) {
    if (!isNative()) return () => {};

    let isListening = true;
    let handle = null;
    const removeHandle = (target) =>
      target.remove().catch((error) => reportError('Error al dejar de escuchar el botón Atrás:', error));

    const subscribe = async () => {
      const { App } = await loadApp();
      const newHandle = await App.addListener(BACK_BUTTON_EVENT, () => {
        if (isListening) onBack();
      });
      // Si se dejó de escuchar mientras se registraba, se quita enseguida.
      if (isListening) handle = newHandle;
      else await removeHandle(newHandle);
    };
    subscribe().catch((error) => reportError('Error al escuchar el botón Atrás:', error));

    return () => {
      isListening = false;
      if (handle) removeHandle(handle);
    };
  },

  /**
   * Sale de la app como lo hace Android con Atrás en la pantalla principal: la
   * manda a segundo plano. Si eso falla, cierra la Activity.
   * @returns {Promise<void>}
   */
  async leaveApp() {
    if (!isNative()) return;
    try {
      const { App } = await loadApp();
      try {
        await App.minimizeApp();
      } catch (error) {
        reportError('No se pudo minimizar la app; se cierra:', error);
        await App.exitApp();
      }
    } catch (error) {
      reportError('Error al salir de la app:', error);
    }
  },
});

// El plugin nativo se carga solo en la app: el build web no lo necesita.
// Se devuelve el módulo entero (que trae `App`), no el plugin suelto.
const loadAppPlugin = () => import('@capacitor/app');

export const nativeBack = createNativeBack({
  isNative: () => Capacitor.isNativePlatform(),
  loadApp: loadAppPlugin,
  reportError: (message, error) => console.error(message, error),
});
