// Guardar un archivo generado por la app (el backup, un extracto en PDF).
// - En el navegador / PWA: descarga normal.
// - En la app Android (Capacitor): el WebView no descarga blobs, así que se
//   escribe en la caché privada de la app y se abre el menú de compartir de
//   Android, donde el usuario elige dónde guardarlo o a quién enviarlo.
//
// El contenido llega como texto (`text`) o, si es binario, en base64 (`base64`).
import { Capacitor } from '@capacitor/core';

// Carpeta dentro de la caché privada. Después de cada exportación se borran
// las copias anteriores: nunca queda más de un archivo exportado en el dispositivo.
const EXPORT_FOLDER = 'exportados';
// Al arrancar se borran los exportados más viejos que esto. No antes: la app
// que recibió el archivo puede tardar en leerlo.
const EXPORT_MAX_AGE_MS = 60 * 60 * 1000;
// Mensaje con el que el plugin Share rechaza cuando el menú se cierra sin pasar
// a otra app. No es prueba de que no se compartió: también llega cuando el
// destino elegido se muestra como un diálogo encima de esta app.
const SHARE_CANCELED = 'Share canceled';
const DEFAULT_SHARE_TITLE = 'Guardar o enviar el archivo';
const REVOKE_DELAY_MS = 1000;

const isBinary = (file) => typeof file.base64 === 'string';

const assertHasContent = (file) => {
  if (!isBinary(file) && typeof file.text !== 'string') throw new Error('El archivo no tiene contenido');
};

// Opciones de escritura según el contenido. Sin `encoding` el plugin toma
// `data` como base64 y escribe los bytes; con UTF8 escribe el texto tal cual.
const writeContent = (file, Encoding) =>
  isBinary(file) ? { data: file.base64 } : { data: file.text, encoding: Encoding.UTF8 };

/**
 * @typedef {{ fileName: string, mimeType: string, text?: string, base64?: string, shareTitle?: string }} SavedFile
 *   archivo a guardar: de texto (`text`) o binario en base64 (`base64`).
 *   `shareTitle` es el título del menú de compartir de Android.
 */

/**
 * @param {{ isNative: () => boolean, loadNative: () => Promise<object>, download: (file: SavedFile) => void }} platform
 * @returns {(file: SavedFile) => Promise<'downloaded' | 'shared' | 'cancelled'>}
 */
export const createFileSaver = ({ isNative, loadNative, download }) => async (file) => {
  assertHasContent(file);
  if (!isNative()) {
    download(file);
    return 'downloaded';
  }

  const { Filesystem, Share, Directory, Encoding } = await loadNative();
  const { uri } = await Filesystem.writeFile({
    path: `${EXPORT_FOLDER}/${file.fileName}`,
    ...writeContent(file, Encoding),
    directory: Directory.Cache,
    recursive: true,
  });
  const removeExported = (name) =>
    Filesystem.deleteFile({ path: `${EXPORT_FOLDER}/${name}`, directory: Directory.Cache });
  const { files } = await Filesystem.readdir({ path: EXPORT_FOLDER, directory: Directory.Cache });
  await Promise.all(files.filter((entry) => entry.name !== file.fileName).map((entry) => removeExported(entry.name)));

  try {
    await Share.share({ title: file.fileName, files: [uri], dialogTitle: file.shareTitle ?? DEFAULT_SHARE_TITLE });
    return 'shared';
  } catch (error) {
    if (error?.message !== SHARE_CANCELED) throw error;
    // El archivo no se borra acá: "cancelado" no garantiza que nadie lo esté
    // leyendo (ver SHARE_CANCELED). Lo borran la próxima exportación o el arranque.
    return 'cancelled';
  }
};

// Sin fecha de modificación no se puede saber si alguien lo sigue leyendo,
// pero tampoco debe quedar para siempre: se trata como viejo.
const isOlderThan = (entry, limit) => !(entry.mtime > limit);

/**
 * Borra los archivos exportados viejos que hayan quedado en la caché privada.
 * Se llama al arrancar la app: un archivo compartido solo tiene que vivir
 * hasta que la otra app lo lee.
 * @param {{ isNative: () => boolean, loadNative: () => Promise<object>, now?: () => number }} platform
 * @returns {() => Promise<void>}
 */
export const createExportCleaner = ({ isNative, loadNative, now = Date.now }) => async () => {
  if (!isNative()) return;
  const { Filesystem, Directory } = await loadNative();
  // La carpeta no existe hasta la primera exportación. Se mira en la raíz de la
  // caché en vez de listarla directamente, que sería un error del plugin.
  const cache = await Filesystem.readdir({ path: '', directory: Directory.Cache });
  if (!cache.files.some((entry) => entry.name === EXPORT_FOLDER)) return;

  const { files } = await Filesystem.readdir({ path: EXPORT_FOLDER, directory: Directory.Cache });
  const limit = now() - EXPORT_MAX_AGE_MS;
  await Promise.all(
    files
      .filter((entry) => isOlderThan(entry, limit))
      .map((entry) => Filesystem.deleteFile({ path: `${EXPORT_FOLDER}/${entry.name}`, directory: Directory.Cache })),
  );
};

const base64ToBytes = (base64) => Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));

/**
 * Contenido del archivo como Blob, para descargarlo en el navegador.
 * @param {SavedFile} file
 * @returns {Blob}
 */
export const fileBlob = (file) =>
  new Blob([isBinary(file) ? base64ToBytes(file.base64) : file.text], { type: file.mimeType });

const downloadInBrowser = (file) => {
  const url = URL.createObjectURL(fileBlob(file));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Se libera después de un momento: revocar enseguida puede cortar la descarga.
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
};

// Los plugins nativos se cargan solo en la app: el build web no los necesita.
const loadNativePlugins = async () => {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  return { Filesystem, Share, Directory, Encoding };
};

const isNativeApp = () => Capacitor.isNativePlatform();

const saveFile = createFileSaver({ isNative: isNativeApp, loadNative: loadNativePlugins, download: downloadInBrowser });

export const clearExportedFiles = createExportCleaner({ isNative: isNativeApp, loadNative: loadNativePlugins });

/**
 * Guarda un archivo de texto (el backup en JSON).
 * @param {{ fileName: string, text: string, mimeType: string, shareTitle?: string }} file
 * @returns {Promise<'downloaded' | 'shared' | 'cancelled'>}
 */
export const saveTextFile = ({ fileName, text, mimeType, shareTitle }) =>
  saveFile({ fileName, text, mimeType, shareTitle });

/**
 * Guarda un archivo binario cuyo contenido llega en base64 (un PDF).
 * @param {{ fileName: string, base64: string, mimeType: string, shareTitle?: string }} file
 * @returns {Promise<'downloaded' | 'shared' | 'cancelled'>}
 */
export const saveBase64File = ({ fileName, base64, mimeType, shareTitle }) =>
  saveFile({ fileName, base64, mimeType, shareTitle });
