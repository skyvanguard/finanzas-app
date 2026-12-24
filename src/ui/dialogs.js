// Diálogos propios de la app: confirmar una acción o avisar algo.
//
// Reemplazan a `confirm()` y `alert()`. En la app Android esos abren ventanas
// nativas de Capacitor con los botones en inglés ("CANCEL", "OK") y sin el
// estilo de la app. Acá solo vive la cola de diálogos pendientes; quien los
// dibuja es `DialogHost`.

const DEFAULT_CONFIRM_LABEL = 'Aceptar';
const DEFAULT_CANCEL_LABEL = 'Cancelar';
const DEFAULT_ALERT_LABEL = 'Entendido';

export const DIALOG_KIND = { CONFIRM: 'confirm', ALERT: 'alert' };

// Un diálogo recién aparecido no atiende toques durante este tiempo. Sin esto,
// un doble toque en "Eliminar todo" confirmaría también la advertencia que
// aparece enseguida en el mismo lugar, sin que nadie llegue a leerla.
export const ANSWER_DELAY_MS = 400;

/**
 * @param {number} shownAtMs cuándo apareció el diálogo
 * @param {number} nowMs
 * @returns {boolean} true si ya pasó el tiempo para atender un toque
 */
export const isReadyForAnswer = (shownAtMs, nowMs) => nowMs - shownAtMs >= ANSWER_DELAY_MS;

/**
 * @typedef {{
 *   id: number,
 *   kind: 'confirm' | 'alert',
 *   message: string,
 *   confirmLabel: string,
 *   cancelLabel?: string,
 *   isDanger: boolean,
 * }} Dialog
 */

/**
 * Cola de diálogos: se muestra uno por vez, en el orden en que se pidieron.
 * Cada instancia es independiente (los tests crean la suya).
 */
export const createDialogStore = () => {
  let queue = [];
  let listeners = [];
  let nextId = 1;

  const notify = () => listeners.forEach((listener) => listener());

  const open = (dialog) =>
    new Promise((resolve) => {
      queue = [...queue, { ...dialog, id: nextId, resolve }];
      nextId += 1;
      notify();
    });

  return {
    /**
     * @param {() => void} listener se llama cada vez que cambia el diálogo visible
     * @returns {() => void} deja de avisar
     */
    subscribe(listener) {
      listeners = [...listeners, listener];
      return () => {
        listeners = listeners.filter((item) => item !== listener);
      };
    },

    /** @returns {Dialog | null} el diálogo que hay que mostrar ahora */
    getCurrent: () => queue[0] ?? null,

    /**
     * Pregunta algo que se responde con sí o no.
     * @param {string} message
     * @param {{ confirmLabel?: string, cancelLabel?: string, isDanger?: boolean }} [options]
     *   `isDanger` pinta de rojo el botón de confirmar (borrar, reemplazar)
     * @returns {Promise<boolean>} true si confirmó; false si canceló o volvió atrás
     */
    confirm(message, { confirmLabel = DEFAULT_CONFIRM_LABEL, cancelLabel = DEFAULT_CANCEL_LABEL, isDanger = false } = {}) {
      return open({ kind: DIALOG_KIND.CONFIRM, message: String(message), confirmLabel, cancelLabel, isDanger });
    },

    /**
     * Avisa algo. La promesa se cumple cuando el usuario cierra el aviso.
     * @param {string} message
     * @param {{ confirmLabel?: string }} [options]
     * @returns {Promise<void>}
     */
    async alert(message, { confirmLabel = DEFAULT_ALERT_LABEL } = {}) {
      await open({ kind: DIALOG_KIND.ALERT, message: String(message), confirmLabel, isDanger: false });
    },

    /**
     * Cierra un diálogo con su respuesta. Cerrar uno que ya no está no hace nada.
     * @param {number} id
     * @param {boolean} isConfirmed
     */
    close(id, isConfirmed) {
      const dialog = queue.find((item) => item.id === id);
      if (!dialog) return;
      queue = queue.filter((item) => item.id !== id);
      dialog.resolve(isConfirmed);
      notify();
    },
  };
};

export const dialogStore = createDialogStore();

export const confirmDialog = (message, options) => dialogStore.confirm(message, options);
export const alertDialog = (message, options) => dialogStore.alert(message, options);
