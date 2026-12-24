import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useBackClose } from '../navigation/useBackClose';
import { DIALOG_KIND, dialogStore, isReadyForAnswer } from './dialogs';

const MESSAGE_ID = 'dialog-message';

// Dibuja el diálogo pendiente (ver `dialogs.js`) por encima de todo lo demás.
// Atrás, o tocar fuera, responde que no. En una acción peligrosa el foco queda
// en "Cancelar", para que un Enter no borre nada.
export function DialogHost() {
  const dialog = useSyncExternalStore(dialogStore.subscribe, dialogStore.getCurrent);
  const dialogId = dialog?.id ?? null;
  // Cuándo apareció el diálogo que se está mostrando.
  const shownAtRef = useRef(0);
  useEffect(() => {
    shownAtRef.current = performance.now();
  }, [dialogId]);

  const answer = (isConfirmed) => {
    if (dialog) dialogStore.close(dialog.id, isConfirmed);
  };
  // Los toques esperan a que el diálogo termine de aparecer (ver `isReadyForAnswer`).
  const isReady = () => isReadyForAnswer(shownAtRef.current, performance.now());
  const answerTap = (isConfirmed) => {
    if (isReady()) answer(isConfirmed);
  };
  // Un toque que se ignora tampoco se lleva el foco a otro botón.
  const keepFocusOnEarlyPress = (event) => {
    if (!isReady()) event.preventDefault();
  };
  useBackClose(dialog !== null, () => answer(false));

  if (!dialog) return null;

  const isConfirm = dialog.kind === DIALOG_KIND.CONFIRM;
  return (
    // La `key` hace que cada diálogo se dibuje de cero: vuelve a entrar con su
    // animación (se nota que es otro) y el foco va al botón que corresponde.
    <div
      key={dialog.id}
      className="modal-overlay fixed inset-0 z-[100] flex items-center justify-center px-6 touch-none"
      onClick={() => answerTap(false)}
      onMouseDownCapture={keepFocusOnEarlyPress}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-describedby={MESSAGE_ID}
        className="dialog-nu fade-in-up w-full max-w-sm p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <p id={MESSAGE_ID} className="text-white text-base leading-relaxed whitespace-pre-line break-words">
          {dialog.message}
        </p>
        <div className="mt-6 flex gap-3">
          {isConfirm && (
            <button
              type="button"
              autoFocus={dialog.isDanger}
              data-dialog-action="cancel"
              onClick={() => answerTap(false)}
              className="dialog-nu-button flex-1 bg-white/10 text-white font-medium"
            >
              {dialog.cancelLabel}
            </button>
          )}
          <button
            type="button"
            autoFocus={!dialog.isDanger}
            data-dialog-action="confirm"
            onClick={() => answerTap(true)}
            className={`dialog-nu-button flex-1 text-white font-semibold ${dialog.isDanger ? 'bg-[#ff6b6b]' : 'bg-primary'}`}
          >
            {dialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
