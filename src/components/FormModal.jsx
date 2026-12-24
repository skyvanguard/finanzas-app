import { ArrowLeft, X } from 'lucide-react';
import { useBackClose } from '../navigation/useBackClose';

// Modal a pantalla completa con encabezado fijo y contenido desplazable.
// Con `showBackArrow` el botón de cerrar es una flecha a la izquierda en lugar de la X.
// Mientras está abierto, el botón Atrás (Android o navegador) lo cierra con `onClose`.
export function FormModal({ isOpen, onClose, title, children, showBackArrow = false }) {
  useBackClose(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col"
      style={{ backdropFilter: 'blur(30px)', WebkitBackdropFilter: 'blur(30px)' }}
    >
      <div
        className="pt-12 pb-4 px-5 border-b border-[#2a2a2a]"
        style={{ background: 'rgba(26, 26, 26, 0.9)' }}
      >
        <div className="flex items-center gap-4">
          {showBackArrow ? (
            <button onClick={onClose} className="p-2 -ml-2 text-white">
              <ArrowLeft size={24} />
            </button>
          ) : null}
          <h2 className="text-white text-xl font-semibold flex-1">{title}</h2>
          {!showBackArrow && (
            <button onClick={onClose} className="p-2 -mr-2 text-muted">
              <X size={24} />
            </button>
          )}
        </div>
      </div>
      <div className="over-wallpaper flex-1 overflow-auto">{children}</div>
    </div>
  );
}
