import { describe, it, expect, vi } from 'vitest';
import { createNativeBack } from './nativeBack';

// Como el plugin real de Capacitor, el doble es un Proxy que devuelve una función
// para cualquier propiedad, incluida `then`: si el código le hiciera `await` al
// plugin (o lo devolviera desde una función async), la promesa no terminaría
// nunca y el test fallaría por tiempo.
const asCapacitorProxy = (methods) =>
  new Proxy(methods, {
    get: (target, property) => (property in target ? target[property] : () => new Promise(() => {})),
  });

// Doble del plugin App de Capacitor: guarda los listeners y permite disparar el evento.
const fakeAppPlugin = ({ minimizeError, exitError } = {}) => {
  let listeners = [];
  const methods = {
    addListener: vi.fn(async (eventName, listener) => {
      const entry = { eventName, listener };
      listeners = [...listeners, entry];
      return {
        remove: vi.fn(async () => {
          listeners = listeners.filter((item) => item !== entry);
        }),
      };
    }),
    minimizeApp: vi.fn(async () => {
      if (minimizeError) throw minimizeError;
    }),
    exitApp: vi.fn(async () => {
      if (exitError) throw exitError;
    }),
  };
  return {
    App: asCapacitorProxy(methods),
    calls: methods,
    listenerCount: () => listeners.length,
    pressBack: () => listeners.forEach((entry) => entry.listener({ canGoBack: false })),
  };
};

// Deja correr las promesas pendientes (carga del plugin y registro del listener).
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const createOnDevice = (plugin, reportError = vi.fn()) =>
  createNativeBack({ isNative: () => true, loadApp: async () => ({ App: plugin.App }), reportError });

describe('botón Atrás de Android', () => {
  it('en el navegador no carga el plugin ni escucha nada', async () => {
    const loadApp = vi.fn();
    const nativeBack = createNativeBack({ isNative: () => false, loadApp, reportError: vi.fn() });

    const stop = nativeBack.listen(vi.fn());
    await nativeBack.leaveApp();
    stop();

    expect(loadApp).not.toHaveBeenCalled();
  });

  it('en la app escucha el evento backButton y avisa en cada toque', async () => {
    const plugin = fakeAppPlugin();
    const onBack = vi.fn();

    createOnDevice(plugin).listen(onBack);
    await settle();
    plugin.pressBack();
    plugin.pressBack();

    expect(plugin.calls.addListener).toHaveBeenCalledWith('backButton', expect.any(Function));
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it('al dejar de escuchar quita el listener nativo', async () => {
    const plugin = fakeAppPlugin();
    const onBack = vi.fn();
    const stop = createOnDevice(plugin).listen(onBack);
    await settle();

    stop();
    await settle();
    plugin.pressBack();

    expect(plugin.listenerCount()).toBe(0);
    expect(onBack).not.toHaveBeenCalled();
  });

  it('dejar de escuchar antes de que termine el registro (StrictMode) no deja listeners sueltos', async () => {
    const plugin = fakeAppPlugin();
    const firstMount = vi.fn();
    const secondMount = vi.fn();
    const nativeBack = createOnDevice(plugin);

    const stopFirstMount = nativeBack.listen(firstMount);
    stopFirstMount();
    nativeBack.listen(secondMount);
    await settle();
    plugin.pressBack();

    expect(plugin.listenerCount()).toBe(1);
    expect(firstMount).not.toHaveBeenCalled();
    expect(secondMount).toHaveBeenCalledTimes(1);
  });

  it('si quitar el listener nativo falla, informa el error en vez de dejarlo sin atender', async () => {
    const failure = new Error('puente caído');
    const reportError = vi.fn();
    const App = asCapacitorProxy({
      addListener: async () => ({
        remove: async () => {
          throw failure;
        },
      }),
    });
    const nativeBack = createNativeBack({ isNative: () => true, loadApp: async () => ({ App }), reportError });
    const stop = nativeBack.listen(vi.fn());
    await settle();

    stop();
    await settle();

    expect(reportError).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('si el plugin no se puede cargar, informa el error', async () => {
    const reportError = vi.fn();
    const failure = new Error('plugin no instalado');
    const nativeBack = createNativeBack({
      isNative: () => true,
      loadApp: async () => {
        throw failure;
      },
      reportError,
    });

    nativeBack.listen(vi.fn());
    await settle();

    expect(reportError).toHaveBeenCalledWith(expect.any(String), failure);
  });
});

describe('salir de la app', () => {
  it('la manda a segundo plano, sin cerrarla', async () => {
    const plugin = fakeAppPlugin();

    await createOnDevice(plugin).leaveApp();

    expect(plugin.calls.minimizeApp).toHaveBeenCalledTimes(1);
    expect(plugin.calls.exitApp).not.toHaveBeenCalled();
  });

  it('si no se puede minimizar, la cierra e informa el error', async () => {
    const failure = new Error('sin Activity');
    const plugin = fakeAppPlugin({ minimizeError: failure });
    const reportError = vi.fn();

    await createOnDevice(plugin, reportError).leaveApp();

    expect(plugin.calls.exitApp).toHaveBeenCalledTimes(1);
    expect(reportError).toHaveBeenCalledWith(expect.any(String), failure);
  });

  it('si tampoco se puede cerrar, informa el error en vez de fallar', async () => {
    const exitFailure = new Error('no se pudo cerrar');
    const plugin = fakeAppPlugin({ minimizeError: new Error('sin Activity'), exitError: exitFailure });
    const reportError = vi.fn();

    await expect(createOnDevice(plugin, reportError).leaveApp()).resolves.toBeUndefined();

    expect(reportError).toHaveBeenLastCalledWith(expect.any(String), exitFailure);
  });
});
