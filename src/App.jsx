import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { FinancesProvider } from './context/FinancesContext';
import { useFinances } from './context/useFinances';
import { getWallpaper } from './db/database';
import { DEFAULT_BRIGHTNESS, surfaceBoost } from './domain/wallpaper';
import { ROOT_VIEW } from './navigation/backStack';
import { useBackNavigation } from './navigation/useBackNavigation';
import Dashboard from './components/Dashboard';
import Transactions from './components/Transactions';
import Accounts from './components/Accounts';
import Categories from './components/Categories';
import Payments from './components/Payments';
import Settings from './components/Settings';
import AddTransaction from './components/AddTransaction';
import Navigation from './components/Navigation';
import { DialogHost } from './ui/DialogHost';
import { useHideOnScroll } from './ui/useHideOnScroll';

// Contenido principal: fondo de pantalla, vista activa, botón flotante y navegación.
function AppContent() {
  const {
    isLoading,
    hasStartupError,
    accounts,
    categories,
    loans,
    transactions,
    monthlyPayments,
    paymentSettings,
    refresh,
  } = useFinances();
  const [currentView, setCurrentView] = useState(ROOT_VIEW);
  const [showAddTransaction, setShowAddTransaction] = useState(false);
  // Botón Atrás (Android y navegador): cierra la capa de más arriba, si no vuelve
  // a Inicio, y en Inicio sale de la app.
  useBackNavigation(currentView, setCurrentView);
  const [wallpaper, setWallpaper] = useState({ image: null, brightness: DEFAULT_BRIGHTNESS });
  const isAddButtonHidden = useHideOnScroll(currentView);
  // Visibilidad de saldos, independiente por vista.
  const [visibleBalances, setVisibleBalances] = useState({
    dashboard: false,
    transactions: false,
    accounts: false,
    categories: false,
    loans: false,
  });

  useEffect(() => {
    getWallpaper().then((data) => setWallpaper(data));
  }, []);

  // Ajustes emite 'wallpaper-changed' cuando cambia la imagen o el brillo.
  useEffect(() => {
    const handleWallpaperChanged = (event) => setWallpaper(event.detail);
    window.addEventListener('wallpaper-changed', handleWallpaperChanged);
    return () => window.removeEventListener('wallpaper-changed', handleWallpaperChanged);
  }, []);

  const backgroundImage = wallpaper.image || '/bg.jpg';
  const brightnessPercent = wallpaper.brightness ?? DEFAULT_BRIGHTNESS;
  const brightness = brightnessPercent / 100;

  // Con el fondo muy brillante, tarjetas y campos van un poco más opacos para
  // que el texto se siga leyendo. Va en <html> porque también alcanza a los
  // modales, que se dibujan fuera de <main>.
  useEffect(() => {
    document.documentElement.style.setProperty('--surface-boost', String(surfaceBoost(brightnessPercent)));
  }, [brightnessPercent]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center relative">
        <div className="fixed inset-0 z-0">
          <img
            src={backgroundImage}
            alt=""
            className="w-full h-full object-cover"
            style={{ filter: `brightness(${brightness})` }}
          />
        </div>
        <div className="relative z-10 text-center">
          <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center mx-auto mb-4 animate-pulse">
            <span className="text-white text-2xl font-bold">₲</span>
          </div>
          <p className="text-soft over-wallpaper">Cargando...</p>
        </div>
      </div>
    );
  }

  // Sin la base abierta no se dibuja ninguna vista: se verían vacías, como si
  // los datos se hubieran perdido, y cargar algo ahí no tendría dónde guardarse.
  if (hasStartupError) {
    return (
      <div className="min-h-screen flex items-center justify-center px-8 bg-[#121212]">
        <div role="alert" className="text-center max-w-sm">
          <p className="text-white text-lg font-semibold">No se pudieron abrir tus datos</p>
          <p className="text-soft text-sm mt-3">
            Tus datos no se borraron: siguen guardados en este dispositivo. Cierra la app por completo y vuelve a
            abrirla. Si sigue pasando, instala la última versión de la app.
          </p>
        </div>
      </div>
    );
  }

  const renderView = () => {
    const toggleBalance = (view) =>
      setVisibleBalances((prev) => ({ ...prev, [view]: !prev[view] }));
    const commonProps = { accounts, categories, loans, transactions, onRefresh: refresh };

    switch (currentView) {
      case 'dashboard':
        return (
          <Dashboard
            key="dashboard"
            {...commonProps}
            showBalance={visibleBalances.dashboard}
            toggleBalance={() => toggleBalance('dashboard')}
          />
        );
      case 'transactions':
        return (
          <Transactions
            key="transactions"
            {...commonProps}
            showBalance={visibleBalances.transactions}
            toggleBalance={() => toggleBalance('transactions')}
          />
        );
      case 'accounts':
        return (
          <Accounts
            key="accounts"
            {...commonProps}
            showBalance={visibleBalances.accounts}
            toggleBalance={() => toggleBalance('accounts')}
          />
        );
      case 'categories':
        return (
          <Categories
            key="categories"
            {...commonProps}
            showBalance={visibleBalances.categories}
            toggleBalance={() => toggleBalance('categories')}
          />
        );
      case 'loans':
        return (
          <Payments
            key="loans"
            {...commonProps}
            monthlyPayments={monthlyPayments}
            paymentSettings={paymentSettings}
            showBalance={visibleBalances.loans}
            toggleBalance={() => toggleBalance('loans')}
          />
        );
      case 'settings':
        return <Settings key="settings" {...commonProps} />;
      default:
        return (
          <Dashboard
            key="dashboard"
            {...commonProps}
            showBalance={visibleBalances.dashboard}
            toggleBalance={() => toggleBalance('dashboard')}
          />
        );
    }
  };

  return (
    <div className="min-h-screen relative" style={{ paddingBottom: '200px' }}>
      <div className="fixed inset-0 z-0">
        <img
          src={backgroundImage}
          alt=""
          className="w-full h-full object-cover"
          style={{ filter: `brightness(${brightness})` }}
        />
      </div>
      <main className="over-wallpaper px-5 pt-6 relative z-10">{renderView()}</main>
      {(currentView === 'dashboard' || currentView === 'transactions') && (
        <button
          onClick={() => setShowAddTransaction(true)}
          aria-label="Nuevo movimiento"
          aria-hidden={isAddButtonHidden}
          tabIndex={isAddButtonHidden ? -1 : 0}
          className={`fab-nu fixed right-5 flex items-center justify-center text-white z-40 ${isAddButtonHidden ? 'fab-nu-hidden' : ''}`}
        >
          <Plus size={26} strokeWidth={2.5} />
        </button>
      )}
      <Navigation currentView={currentView} setCurrentView={setCurrentView} />
      {showAddTransaction && (
        <AddTransaction
          accounts={accounts}
          categories={categories}
          onClose={() => setShowAddTransaction(false)}
          onSave={() => {
            setShowAddTransaction(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function App() {
  return (
    <FinancesProvider>
      <AppContent />
      <DialogHost />
    </FinancesProvider>
  );
}

export default App;
