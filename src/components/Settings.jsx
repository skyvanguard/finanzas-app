import { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ChevronRight,
  Download,
  FileText,
  ImageIcon,
  Palette,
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
  saveTheme,
  saveWallpaper,
} from '../db/database';
import { userMessage } from '../domain/errors';
import { reloadApp } from '../navigation/reloadApp';
import { alertDialog, confirmDialog } from '../ui/dialogs';
import { saveTextFile } from '../platform/saveFile';
import { getLocalDate } from '../utils/dateHelpers';
import StatementModal from './StatementModal';
import { tint } from '../ui/typeStyles';
// Versión de la app: la misma que usa el APK (sale de package.json).
import { version as APP_VERSION } from '../../package.json';

// Dentro de la APK no tiene sentido ofrecer "instalar la app" desde Chrome.
const IS_NATIVE_APP = Capacitor.isNativePlatform();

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

const DEFAULT_WALLPAPER = { image: null, brightness: 50 };

const IMPORT_QUESTION = '¿Reemplazar todos los datos actuales con este backup?';
// Un backup de antes de los pagos del mes no trae esa lista: la que había se conserva.
const IMPORTED_KEEPING_PAYMENTS =
  'Datos importados correctamente.\n\nEl backup es de una versión anterior y no trae pagos del mes: se conservó la lista que tenías. Los pagos que habías registrado con un movimiento vuelven a quedar pendientes, porque los movimientos ahora son los del backup.';

// La foto de fondo se achica antes de guardarla: guardada tal cual ocupa varios MB
// en IndexedDB y en cada backup.
const WALLPAPER_MAX_SIDE_PX = 1600;
const WALLPAPER_JPEG_QUALITY = 0.8;

// Aplica los colores del tema como variables CSS globales.
const applyTheme = (colors) => {
  document.documentElement.style.setProperty('--color-primary', colors.primary);
  document.documentElement.style.setProperty('--color-income', colors.income);
  document.documentElement.style.setProperty('--color-expense', colors.expense);
  document.documentElement.style.setProperty('--color-transfer', colors.transfer);
};

// Decodifica una imagen; rechaza si el navegador no puede leerla (archivo dañado,
// formato no soportado o que no es una imagen).
const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('No se pudo leer la imagen'));
    image.src = src;
  });

// Devuelve la foto como data URL JPEG con el lado mayor de a lo sumo 1600 px.
const downscaleWallpaper = async (file) => {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await loadImage(objectUrl);
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) throw new Error('La imagen no tiene tamaño');

    const scale = Math.min(1, WALLPAPER_MAX_SIDE_PX / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D no disponible');
    // JPEG no tiene transparencia: las zonas transparentes quedan negras a propósito.
    context.fillStyle = '#000';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', WALLPAPER_JPEG_QUALITY);
    // Si el canvas falla (p. ej. sin memoria) toDataURL devuelve "data:,".
    if (!dataUrl.startsWith('data:image/jpeg')) throw new Error('No se pudo convertir la imagen');
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

// Pantalla de ajustes: tema, fondo de pantalla, extractos, respaldo de datos y zona de peligro.
export default function Settings({ accounts = [], categories = [], transactions = [] }) {
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [showStatement, setShowStatement] = useState(false);
  // Estado declarado en el original pero nunca leído ni actualizado (se conserva por fidelidad).
  const [_unusedFlag, _setUnusedFlag] = useState(false);
  const [theme, setTheme] = useState({
    primary: '#8b5cf6',
    income: '#00d09c',
    expense: '#ff6b6b',
    transfer: '#8b5cf6',
  });
  const [editingColor, setEditingColor] = useState(null);
  const [wallpaper, setWallpaper] = useState(DEFAULT_WALLPAPER);
  // Último fondo mostrado. Los guardados lo leen de acá y no del estado capturado
  // por cada handler, que puede estar viejo (p. ej. al soltar el control de brillo).
  const wallpaperRef = useRef(DEFAULT_WALLPAPER);
  const importInputRef = useRef(null);
  const wallpaperInputRef = useRef(null);
  const brightnessInputRef = useRef(null);

  useEffect(() => {
    let isActive = true;
    const loadTheme = async () => {
      const data = await getTheme();
      if (!isActive) return;
      setTheme(data);
      applyTheme(data);
    };
    const loadWallpaper = async () => {
      const data = await getWallpaper();
      if (!isActive) return;
      wallpaperRef.current = data;
      setWallpaper(data);
    };
    loadTheme().catch((error) => console.error('Error al cargar el tema:', error));
    loadWallpaper().catch((error) => console.error('Error al cargar el fondo:', error));
    return () => {
      isActive = false;
    };
  }, []);

  // El brillo se guarda una sola vez al soltar el control: el evento nativo `change`
  // de un range salta al terminar de arrastrar (o con cada tecla). Mientras se
  // arrastra solo se actualiza la vista previa (onChange de React = evento `input`).
  useEffect(() => {
    const input = brightnessInputRef.current;
    if (!input) return undefined;
    const persistBrightness = async () => {
      try {
        // Se lee el valor del propio control por si `change` llegara sin un `input` previo.
        await saveWallpaper({ ...wallpaperRef.current, brightness: Number(input.value) });
      } catch (error) {
        console.error('Error:', error);
        alertDialog(userMessage(error, 'Error al guardar el brillo'));
      }
    };
    input.addEventListener('change', persistBrightness);
    return () => input.removeEventListener('change', persistBrightness);
  }, []);

  // Muestra un fondo en Ajustes y en toda la app (no lo guarda).
  const showWallpaper = (next) => {
    wallpaperRef.current = next;
    setWallpaper(next);
    window.dispatchEvent(new CustomEvent('wallpaper-changed', { detail: next }));
  };

  // Achica la imagen elegida, la guarda y recién entonces la muestra.
  const handleWallpaperUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    let image;
    try {
      image = await downscaleWallpaper(file);
    } catch (error) {
      console.error('Error:', error);
      alertDialog('No se pudo cargar la imagen. Probá con otra foto.');
      return;
    }

    const updated = { ...wallpaperRef.current, image };
    try {
      await saveWallpaper(updated);
      // Si se movió el brillo mientras se guardaba, ese guardado llevó la imagen
      // anterior: se guarda de nuevo la combinación vigente.
      const latest = { ...wallpaperRef.current, image };
      if (latest.brightness !== updated.brightness) await saveWallpaper(latest);
      showWallpaper(latest);
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar el fondo'));
    }
  };

  const handleBrightnessPreview = (value) => {
    showWallpaper({ ...wallpaperRef.current, brightness: Number(value) });
  };

  const handleResetWallpaper = async () => {
    try {
      await saveWallpaper(DEFAULT_WALLPAPER);
      showWallpaper(DEFAULT_WALLPAPER);
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al guardar el fondo'));
    }
  };

  const handleColorChange = async (key, color) => {
    const updated = { ...theme, [key]: color };
    setTheme(updated);
    applyTheme(updated);
    await saveTheme(updated);
    setEditingColor(null);
  };

  // Descarga un JSON con todos los datos de la base. El nombre lleva la fecha
  // local: con toISOString() (UTC) un backup hecho de noche salía con la de mañana.
  const handleExport = async () => {
    setIsExporting(true);
    try {
      const outcome = await saveTextFile({
        fileName: `finanzas-backup-${getLocalDate()}.json`,
        text: await exportData(),
        mimeType: 'application/json',
        shareTitle: 'Guardar o enviar el backup',
      });
      // En la app, el menú de compartir de Android ya es la confirmación.
      if (outcome === 'downloaded') alertDialog('Backup exportado correctamente');
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al exportar'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleImport = async (event) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;

    const isConfirmed = await confirmDialog(IMPORT_QUESTION, {
      confirmLabel: 'Reemplazar',
      isDanger: true,
    });
    if (!isConfirmed) {
      input.value = '';
      return;
    }

    setIsImporting(true);
    try {
      const text = await file.text();
      const { keptMonthlyPayments } = await importData(text);
      // Se espera a que cierre el aviso: la recarga se lo llevaría puesto.
      await alertDialog(keptMonthlyPayments ? IMPORTED_KEEPING_PAYMENTS : 'Datos importados correctamente');
      // Recarga completa para aplicar tema, fondo y datos importados. Sin esto, el
      // fondo viejo que queda en pantalla podía pisar al importado al tocar el brillo.
      await reloadApp();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al importar'));
    } finally {
      setIsImporting(false);
      input.value = '';
    }
  };

  // Borra los movimientos pero no toca los saldos: son el dinero real de cada cuenta.
  const handleResetTransactions = async () => {
    const wantsToDelete = await confirmDialog(
      '¿Eliminar TODAS las transacciones? Los saldos de tus cuentas no cambian.\n\nLos pagos del mes que registraste con un movimiento vuelven a quedar pendientes.',
      { confirmLabel: 'Eliminar todo', isDanger: true },
    );
    if (!wantsToDelete) return;
    const isSure = await confirmDialog('Última advertencia: esta acción no se puede deshacer.', {
      confirmLabel: 'Sí, eliminar',
      isDanger: true,
    });
    if (!isSure) return;
    try {
      const db = await getDB();
      await db.clear('transactions');
      await reloadApp();
    } catch (error) {
      console.error('Error:', error);
      alertDialog(userMessage(error, 'Error al reiniciar'));
    }
  };

  return (
    <div className="space-y-5 fade-in-up">
      <div className="pt-4">
        <h1 className="text-white text-lg font-semibold">Ajustes</h1>
        <p className="text-backdrop text-sm">Configuración y datos</p>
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
                  <p className="text-muted text-xs">Botones y acentos</p>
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
                  <p className="text-muted text-xs">Dinero que entra</p>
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
                  <p className="text-muted text-xs">Dinero que sale</p>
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
                  <p className="text-muted text-xs">Movimientos entre cuentas</p>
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
              style={{ background: tint('var(--color-primary)', 20) }}
            >
              <ImageIcon size={20} className="text-primary" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Cambiar imagen</p>
              <p className="text-muted text-xs">
                {wallpaper.image ? 'Imagen personalizada' : 'Usando imagen por defecto'}
              </p>
            </div>
            <ChevronRight size={18} className="text-faint" />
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
                <p className="text-muted text-xs">{wallpaper.brightness}%</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <Sun size={14} className="text-muted" />
              <input
                ref={brightnessInputRef}
                type="range"
                min="10"
                max="100"
                value={wallpaper.brightness}
                onChange={(event) => handleBrightnessPreview(event.target.value)}
                className="flex-1 h-1.5 rounded-full appearance-none cursor-pointer"
                style={{
                  background: `linear-gradient(to right, var(--color-primary) ${wallpaper.brightness}%, rgba(255,255,255,0.15) ${wallpaper.brightness}%)`,
                }}
              />
              <Sun size={18} className="text-soft" />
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
                <p className="text-muted text-xs">Volver a la imagen por defecto</p>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Extractos */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Extractos</p>
        <div className="card">
          <button onClick={() => setShowStatement(true)} className="w-full p-4 flex items-center gap-4 text-left">
            <div className="w-11 h-11 bg-primary/20 rounded-xl flex items-center justify-center">
              <FileText size={20} className="text-primary" />
            </div>
            <div className="flex-1">
              <p className="text-white font-medium">Descarga de extracto</p>
              <p className="text-muted text-xs">PDF por período y cuenta</p>
            </div>
            <ChevronRight size={18} className="text-faint" />
          </button>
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
              <p className="text-muted text-xs">Guarda una copia de todos tus datos</p>
            </div>
            {isExporting ? (
              <div className="w-5 h-5 border-2 border-[#00d09c]/30 border-t-[#00d09c] rounded-full animate-spin" />
            ) : (
              <ChevronRight size={18} className="text-faint" />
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
              <p className="text-muted text-xs">Restaura desde un archivo</p>
            </div>
            {isImporting ? (
              <div className="w-5 h-5 border-2 border-[#3b82f6]/30 border-t-[#3b82f6] rounded-full animate-spin" />
            ) : (
              <ChevronRight size={18} className="text-faint" />
            )}
          </button>
        </div>
        {/* Fuera de la tarjeta: divide-y le pone borde inferior a todo hijo que no sea
            el último, y con el input oculto al final "Importar" quedaba con una línea suelta. */}
        <input ref={importInputRef} type="file" accept=".json,application/json" onChange={handleImport} className="hidden" />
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
              <p className="text-muted text-xs">Elimina todos los movimientos</p>
            </div>
            <ChevronRight size={18} className="text-faint" />
          </button>
        </div>
      </div>

      {/* Información */}
      <div>
        <p className="text-white text-xs font-semibold mb-2 uppercase tracking-wider">Información</p>
        <div className="card p-4 space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-muted text-sm">Versión</span>
            <span className="text-white font-medium">{APP_VERSION}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-muted text-sm">Formato de datos</span>
            <span className="text-white font-medium">{EXPORT_VERSION}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-muted text-sm">Almacenamiento</span>
            <span className="text-white font-medium">IndexedDB</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-muted text-sm">Modo</span>
            <span className="px-2 py-1 rounded-lg bg-[#00d09c]/20 text-[#00d09c] text-xs font-medium">Offline</span>
          </div>
        </div>
      </div>

      {/* Instalar app: solo en el navegador; la APK ya es una app instalada */}
      {!IS_NATIVE_APP && (
        <div className="card p-4">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 bg-primary/20 rounded-xl flex items-center justify-center shrink-0">
              <Smartphone size={20} className="text-primary" />
            </div>
            <div>
              <p className="text-white font-medium mb-1">Instalar App</p>
              <p className="text-muted text-xs leading-relaxed">
                {'Abrí el menú de Chrome (⋮) y seleccioná "Instalar app" o "Añadir a pantalla de inicio".'}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="bg-[#1a1a1a] border border-primary/30 rounded-xl p-4">
        <p className="text-soft text-sm">
          <strong className="text-primary">Tip:</strong>
          {' Exportá un backup regularmente para no perder tus datos. Todo se guarda localmente en tu dispositivo.'}
        </p>
      </div>

      {showStatement && (
        <StatementModal
          accounts={accounts}
          categories={categories}
          transactions={transactions}
          wallpaper={wallpaper}
          onClose={() => setShowStatement(false)}
        />
      )}
    </div>
  );
}
