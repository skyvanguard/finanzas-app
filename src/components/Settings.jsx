import { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  Download,
  ImageIcon,
  Palette,
  RefreshCw,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  EXPORT_VERSION,
  exportData,
  getDB,
  getTheme,
  getWallpaper,
  importData,
  reloadFromBackup,
  saveTheme,
  saveWallpaper,
} from '../db/database';

// Paleta de colores disponibles para personalizar el tema.
const THEME_COLOR_PALETTE = [
  '#8b5cf6',
  '#6366f1',
  '#3b82f6',
  '#06b6d4',
  '#14b8a6',
  '#10b981',
  '#22c55e',
  '#84cc16',
  '#eab308',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#ec4899',
  '#d946ef',
  '#a855f7',
];

// Pantalla de ajustes: tema, fondo de pantalla, respaldo de datos y zona de peligro.
export default function Settings({ onRefresh }) {
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReloading, setIsReloading] = useState(false);
  // Estado declarado en el original pero nunca leído ni actualizado (se conserva por fidelidad).
  const [_unusedFlag, _setUnusedFlag] = useState(false);
  const [theme, setTheme] = useState({
    primary: '#8b5cf6',
    income: '#00d09c',
    expense: '#ff6b6b',
    transfer: '#8b5cf6',
  });
  const [editingColor, setEditingColor] = useState(null);
  const [wallpaper, setWallpaper] = useState({ image: null, brightness: 50 });
  const importInputRef = useRef(null);
  const wallpaperInputRef = useRef(null);

  useEffect(() => {
    loadTheme();
    loadWallpaper();
  }, []);

  const loadWallpaper = async () => {
    const data = await getWallpaper();
    setWallpaper(data);
  };

  // Lee la imagen elegida como data URL, la guarda y avisa a la app del cambio.
  const handleWallpaperUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (loadEvent) => {
      const updated = { ...wallpaper, image: loadEvent.target.result };
      setWallpaper(updated);
      await saveWallpaper(updated);
      window.dispatchEvent(new CustomEvent('wallpaper-changed', { detail: updated }));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleBrightnessChange = async (value) => {
    const updated = { ...wallpaper, brightness: Number(value) };
    setWallpaper(updated);
    await saveWallpaper(updated);
    window.dispatchEvent(new CustomEvent('wallpaper-changed', { detail: updated }));
  };

  const handleResetWallpaper = async () => {
    const defaults = { image: null, brightness: 50 };
    setWallpaper(defaults);
    await saveWallpaper(defaults);
    window.dispatchEvent(new CustomEvent('wallpaper-changed', { detail: defaults }));
  };

  const loadTheme = async () => {
    const data = await getTheme();
    setTheme(data);
    applyTheme(data);
  };

  // Aplica los colores del tema como variables CSS globales.
  const applyTheme = (colors) => {
    document.documentElement.style.setProperty('--color-primary', colors.primary);
    document.documentElement.style.setProperty('--color-income', colors.income);
    document.documentElement.style.setProperty('--color-expense', colors.expense);
    document.documentElement.style.setProperty('--color-transfer', colors.transfer);
  };

  const handleColorChange = async (key, color) => {
    const updated = { ...theme, [key]: color };
    setTheme(updated);
    applyTheme(updated);
    await saveTheme(updated);
    setEditingColor(null);
  };

  const handleReloadBackup = async () => {
    if (confirm('¿Recargar todos los datos desde el backup? Esto reemplazará los datos actuales.')) {
      setIsReloading(true);
      try {
        await reloadFromBackup();
        alert('Datos recargados correctamente');
        window.location.reload();
      } catch (error) {
        console.error('Error:', error);
        alert('Error al recargar: ' + error.message);
      } finally {
        setIsReloading(false);
      }
    }
  };

  // Descarga un JSON con todos los datos de la base.
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const json = await exportData();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `finanzas-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      alert('Backup exportado correctamente');
    } catch (error) {
      console.error('Error:', error);
      alert('Error al exportar');
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!confirm('¿Reemplazar todos los datos actuales con este backup?')) {
      event.target.value = '';
      return;
    }

    setIsImporting(true);
    try {
      const text = await file.text();
      await importData(text);
      alert('Datos importados correctamente');
      onRefresh();
    } catch (error) {
      console.error('Error:', error);
      alert('Error al importar');
    } finally {
      setIsImporting(false);
      event.target.value = '';
    }
  };

  const handleResetTransactions = async () => {
    if (
      confirm('¿Eliminar TODAS las transacciones?') &&
      confirm('ÚLTIMA ADVERTENCIA: Esta acción no se puede deshacer.')
    ) {
      try {
        const db = await getDB();
        await db.clear('transactions');
        window.location.reload();
      } catch (error) {
        console.error('Error:', error);
        alert('Error al reiniciar');
      }
    }
  };

  return (
    <div className="space-y-5 fade-in-up">
      <div className="pt-4">
        <h1 className="text-white text-lg font-semibold">Ajustes</h1>
        <p className="text-white/60 text-sm">Configuración y datos</p>
      </div>

      {/* Personalización */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Personalización</p>
        <div className="card divide-y divide-[#2a2a2a]">
          {/* Color principal */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{ background: `${theme.primary}20` }}
                >
                  <Palette size={20} style={{ color: theme.primary }} />
                </div>
                <div>
                  <p className="text-white font-medium">Color principal</p>
                  <p className="text-[#666] text-xs">Botones y acentos</p>
                </div>
              </div>
              <button
                onClick={() => setEditingColor(editingColor === 'primary' ? null : 'primary')}
                className="w-10 h-10 rounded-full border-2 border-white/20"
                style={{ background: theme.primary }}
              />
            </div>
            {editingColor === 'primary' && (
              <div className="flex gap-2 flex-wrap pt-2">
                {THEME_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    onClick={() => handleColorChange('primary', color)}
                    className={`w-9 h-9 rounded-full transition-all ${theme.primary === color ? 'ring-2 ring-white scale-110' : ''}`}
                    style={{ background: color }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Color ingresos */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{ background: `${theme.income}20` }}
                >
                  <span className="text-lg font-bold" style={{ color: theme.income }}>
                    +
                  </span>
                </div>
                <div>
                  <p className="text-white font-medium">Color ingresos</p>
                  <p className="text-[#666] text-xs">Dinero que entra</p>
                </div>
              </div>
              <button
                onClick={() => setEditingColor(editingColor === 'income' ? null : 'income')}
                className="w-10 h-10 rounded-full border-2 border-white/20"
                style={{ background: theme.income }}
              />
            </div>
            {editingColor === 'income' && (
              <div className="flex gap-2 flex-wrap pt-2">
                {THEME_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    onClick={() => handleColorChange('income', color)}
                    className={`w-9 h-9 rounded-full transition-all ${theme.income === color ? 'ring-2 ring-white scale-110' : ''}`}
                    style={{ background: color }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Color gastos */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{ background: `${theme.expense}20` }}
                >
                  <span className="text-lg font-bold" style={{ color: theme.expense }}>
                    −
                  </span>
                </div>
                <div>
                  <p className="text-white font-medium">Color gastos</p>
                  <p className="text-[#666] text-xs">Dinero que sale</p>
                </div>
              </div>
              <button
                onClick={() => setEditingColor(editingColor === 'expense' ? null : 'expense')}
                className="w-10 h-10 rounded-full border-2 border-white/20"
                style={{ background: theme.expense }}
              />
            </div>
            {editingColor === 'expense' && (
              <div className="flex gap-2 flex-wrap pt-2">
                {THEME_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    onClick={() => handleColorChange('expense', color)}
                    className={`w-9 h-9 rounded-full transition-all ${theme.expense === color ? 'ring-2 ring-white scale-110' : ''}`}
                    style={{ background: color }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Color transferencias */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div
                  className="w-11 h-11 rounded-xl flex items-center justify-center"
                  style={{ background: `${theme.transfer}20` }}
                >
                  <span className="text-lg font-bold" style={{ color: theme.transfer }}>
                    ↔
                  </span>
                </div>
                <div>
                  <p className="text-white font-medium">Color transferencias</p>
                  <p className="text-[#666] text-xs">Movimientos entre cuentas</p>
                </div>
              </div>
              <button
                onClick={() => setEditingColor(editingColor === 'transfer' ? null : 'transfer')}
                className="w-10 h-10 rounded-full border-2 border-white/20"
                style={{ background: theme.transfer }}
              />
            </div>
            {editingColor === 'transfer' && (
              <div className="flex gap-2 flex-wrap pt-2">
                {THEME_COLOR_PALETTE.map((color) => (
                  <button
                    key={color}
                    onClick={() => handleColorChange('transfer', color)}
                    className={`w-9 h-9 rounded-full transition-all ${theme.transfer === color ? 'ring-2 ring-white scale-110' : ''}`}
                    style={{ background: color }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Fondo de pantalla */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Fondo de pantalla</p>
        <div className="card divide-y divide-[#2a2a2a]">
          <button
            onClick={() => wallpaperInputRef.current?.click()}
            className="w-full p-4 flex items-center gap-4 text-left"
          >
            <div
              className="w-11 h-11 rounded-xl flex items-center justify-center"
              style={{ background: 'rgba(139,92,246,0.2)' }}
            >
              <ImageIcon size={20} className="text-[#8b5cf6]" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Cambiar imagen</p>
              <p className="text-white/50 text-xs">
                {wallpaper.image ? 'Imagen personalizada' : 'Usando imagen por defecto'}
              </p>
            </div>
            <ChevronRight size={18} className="text-[#444]" />
          </button>
          <input
            ref={wallpaperInputRef}
            type="file"
            accept="image/*"
            onChange={handleWallpaperUpload}
            className="hidden"
          />
          <div className="p-4">
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(245,158,11,0.2)' }}
              >
                <Sun size={20} className="text-[#f59e0b]" />
              </div>
              <div className="flex-1">
                <p className="text-white font-medium">Brillo del fondo</p>
                <p className="text-white/50 text-xs">{wallpaper.brightness}%</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Sun size={14} className="text-white/40" />
              <input
                type="range"
                min="10"
                max="100"
                value={wallpaper.brightness}
                onChange={(event) => handleBrightnessChange(event.target.value)}
                className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, #8b5cf6 ${wallpaper.brightness}%, rgba(255,255,255,0.15) ${wallpaper.brightness}%)`,
                }}
              />
              <Sun size={18} className="text-white/70" />
            </div>
          </div>
          {wallpaper.image && (
            <button onClick={handleResetWallpaper} className="w-full p-4 flex items-center gap-4 text-left">
              <div
                className="w-11 h-11 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(255,107,107,0.2)' }}
              >
                <Trash2 size={20} className="text-[#ff6b6b]" />
              </div>
              <div className="flex-1">
                <p className="text-white font-medium">Quitar fondo personalizado</p>
                <p className="text-white/50 text-xs">Volver a la imagen por defecto</p>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Respaldo de datos */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Respaldo de Datos</p>
        <div className="card divide-y divide-[#2a2a2a]">
          <button
            onClick={handleExport}
            disabled={isExporting}
            className="w-full p-4 flex items-center gap-4 text-left"
          >
            <div className="w-11 h-11 bg-[#00d09c]/20 rounded-xl flex items-center justify-center">
              <Download size={20} className="text-[#00d09c]" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Exportar Backup</p>
              <p className="text-[#666] text-xs">Descarga todos tus datos</p>
            </div>
            {isExporting ? (
              <div className="w-5 h-5 border-2 border-[#00d09c]/30 border-t-[#00d09c] rounded-full animate-spin" />
            ) : (
              <ChevronRight size={18} className="text-[#444]" />
            )}
          </button>
          <button
            onClick={() => importInputRef.current?.click()}
            disabled={isImporting}
            className="w-full p-4 flex items-center gap-4 text-left"
          >
            <div className="w-11 h-11 bg-[#3b82f6]/20 rounded-xl flex items-center justify-center">
              <Upload size={20} className="text-[#3b82f6]" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Importar Backup</p>
              <p className="text-[#666] text-xs">Restaura desde un archivo</p>
            </div>
            {isImporting ? (
              <div className="w-5 h-5 border-2 border-[#3b82f6]/30 border-t-[#3b82f6] rounded-full animate-spin" />
            ) : (
              <ChevronRight size={18} className="text-[#444]" />
            )}
          </button>
          <input ref={importInputRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
          <button
            onClick={handleReloadBackup}
            disabled={isReloading}
            className="w-full p-4 flex items-center gap-4 text-left border-t border-[#2a2a2a]"
          >
            <div className="w-11 h-11 bg-[#8b5cf6]/20 rounded-xl flex items-center justify-center">
              <RefreshCw size={20} className="text-[#8b5cf6]" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Recargar Backup</p>
              <p className="text-[#666] text-xs">Restaura datos corregidos</p>
            </div>
            {isReloading ? (
              <div className="w-5 h-5 border-2 border-[#8b5cf6]/30 border-t-[#8b5cf6] rounded-full animate-spin" />
            ) : (
              <ChevronRight size={18} className="text-[#444]" />
            )}
          </button>
        </div>
      </div>

      {/* Zona de peligro */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Zona de peligro</p>
        <div className="card">
          <button onClick={handleResetTransactions} className="w-full p-4 flex items-center gap-4 text-left">
            <div className="w-11 h-11 bg-[#ff6b6b]/20 rounded-xl flex items-center justify-center">
              <Trash2 size={20} className="text-[#ff6b6b]" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Limpiar Transacciones</p>
              <p className="text-[#666] text-xs">Elimina todos los movimientos</p>
            </div>
            <ChevronRight size={18} className="text-[#444]" />
          </button>
        </div>
      </div>

      {/* Información */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Información</p>
        <div className="card p-4 space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-[#666] text-sm">Versión</span>
            <span className="text-white font-medium">{EXPORT_VERSION}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[#666] text-sm">Almacenamiento</span>
            <span className="text-white font-medium">IndexedDB</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-[#666] text-sm">Modo</span>
            <span className="px-2 py-1 rounded-lg bg-[#00d09c]/20 text-[#00d09c] text-xs font-medium">Offline</span>
          </div>
        </div>
      </div>

      {/* Instalar app */}
      <div className="card p-4">
        <div className="flex items-start gap-4">
          <div className="w-11 h-11 bg-[#8b5cf6]/20 rounded-xl flex items-center justify-center shrink-0">
            <Smartphone size={20} className="text-[#8b5cf6]" />
          </div>
          <div>
            <p className="text-white font-medium mb-1">Instalar App</p>
            <p className="text-[#666] text-xs leading-relaxed">
              {'Abrí el menú de Chrome (⋮) y seleccioná "Instalar app" o "Añadir a pantalla de inicio".'}
            </p>
          </div>
        </div>
      </div>

      <div className="bg-[#8b5cf6]/10 border border-[#8b5cf6]/20 rounded-xl p-4">
        <p className="text-[#8b5cf6] text-sm">
          <strong>Tip:</strong>
          {' Exportá un backup regularmente para no perder tus datos. Todo se guarda localmente en tu dispositivo.'}
        </p>
      </div>
    </div>
  );
}
