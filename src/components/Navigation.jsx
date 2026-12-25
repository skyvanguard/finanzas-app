import { House, ListChecks, Receipt, Settings, Tag, Wallet } from 'lucide-react';

// Secciones de la barra de navegación inferior.
const NAV_ITEMS = [
  { id: 'dashboard', label: 'Inicio', icon: House },
  { id: 'transactions', label: 'Historial', icon: Receipt },
  { id: 'accounts', label: 'Cuentas', icon: Wallet },
  { id: 'categories', label: 'Categ.', icon: Tag },
  // La vista conserva el id `loans`: ahí están los pagos del mes y los préstamos.
  { id: 'loans', label: 'Pagos', icon: ListChecks },
  { id: 'settings', label: 'Ajustes', icon: Settings },
];

// Barra de navegación fija en la parte inferior de la pantalla.
export default function Navigation({ currentView, setCurrentView }) {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#2a2a2a]"
      style={{
        background: 'rgba(18, 18, 18, 0.9)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
      }}
    >
      <div className="flex h-16 max-w-lg mx-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = currentView === item.id;

          return (
            <button
              key={item.id}
              onClick={() => setCurrentView(item.id)}
              className={`nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon size={22} strokeWidth={isActive ? 2.5 : 1.5} />
              <span className="text-[10px] mt-1 font-medium">{item.label}</span>
              {isActive && <div className="nav-indicator" />}
            </button>
          );
        })}
      </div>
      <div className="h-[env(safe-area-inset-bottom)]" />
    </nav>
  );
}
