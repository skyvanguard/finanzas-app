import { describe, it, expect, vi } from 'vitest';
import { createExportCleaner, createFileSaver, fileBlob } from './saveFile';

const file = { fileName: 'finanzas-backup-2026-12-22.json', text: '{"accounts":[]}', mimeType: 'application/json' };

// Un PDF mínimo inventado, como lo entrega el generador de extractos: en base64.
const PDF_BYTES = [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x33, 0x0a, 0xff, 0x00, 0x80];
const pdfFile = {
  fileName: 'extracto-todas-las-cuentas-2026-12-01_a_2026-12-31.pdf',
  base64: btoa(String.fromCharCode(...PDF_BYTES)),
  mimeType: 'application/pdf',
};

// Dobles de los plugins nativos: registran lo que se les pide. La carpeta de
// exportados ya tiene un backup de otro día.
const OLD_BACKUP = 'finanzas-backup-2026-12-01.json';
const NOW = Date.parse('2026-12-22T15:00:00-03:00');
const MINUTE_MS = 60 * 1000;
const EXPORT_FOLDER = 'exportados';

const fakeNative = ({ shareError, hasExportFolder = true } = {}) => {
  const calls = [];
  // Nombres de los archivos que hay en la carpeta de exportados.
  const folder = new Set([OLD_BACKUP]);
  // Fecha de modificación de cada archivo; los que no figuran son viejos.
  const modifiedAt = new Map();
  const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
  const Filesystem = {
    writeFile: vi.fn(async (options) => {
      calls.push(['writeFile', options]);
      folder.add(nameOf(options.path));
      modifiedAt.set(nameOf(options.path), NOW);
      return { uri: `file:///cache/${options.path}` };
    }),
    readdir: vi.fn(async (options) => {
      calls.push(['readdir', options]);
      // La raíz de la caché: otras carpetas del sistema y, si ya se exportó algo, la de exportados.
      if (options.path === '') {
        return { files: [{ name: 'WebView' }, ...(hasExportFolder ? [{ name: EXPORT_FOLDER }] : [])] };
      }
      if (!hasExportFolder) throw new Error("'readdir' failed because file does not exist.");
      return { files: [...folder].map((name) => ({ name, mtime: modifiedAt.get(name) ?? 0 })) };
    }),
    deleteFile: vi.fn(async (options) => {
      calls.push(['deleteFile', options]);
      folder.delete(nameOf(options.path));
    }),
  };
  const Share = {
    share: vi.fn(async (options) => {
      calls.push(['share', options]);
      if (shareError) throw shareError;
      return { activityType: 'com.example.files' };
    }),
  };
  return { calls, folder, modifiedAt, modules: { Filesystem, Share, Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' } } };
};

const nativeSaver = (native) =>
  createFileSaver({ isNative: () => true, loadNative: async () => native.modules, download: vi.fn() });

describe('guardar un archivo', () => {
  it('en el navegador lo descarga', async () => {
    const download = vi.fn();
    const save = createFileSaver({ isNative: () => false, loadNative: vi.fn(), download });

    expect(await save(file)).toBe('downloaded');
    expect(download).toHaveBeenCalledWith(file);
  });

  it('en la app deja una sola copia en la caché privada y abre el menú de compartir', async () => {
    const native = fakeNative();
    const save = createFileSaver({ isNative: () => true, loadNative: async () => native.modules, download: vi.fn() });

    expect(await save(file)).toBe('shared');

    const written = native.calls.find(([name]) => name === 'writeFile')[1];
    const folder = written.path.slice(0, -file.fileName.length - 1);
    expect(written).toMatchObject({ data: file.text, directory: 'CACHE', encoding: 'utf8', recursive: true });
    // Borra el backup viejo y conserva el recién escrito.
    const deleted = native.calls.filter(([name]) => name === 'deleteFile').map(([, options]) => options);
    expect(deleted).toEqual([{ path: `${folder}/${OLD_BACKUP}`, directory: 'CACHE' }]);
    const shared = native.calls.find(([name]) => name === 'share')[1];
    expect(shared.files).toEqual([`file:///cache/${folder}/${file.fileName}`]);
  });

  it('cancelar el menú de compartir no es un error', async () => {
    const native = fakeNative({ shareError: new Error('Share canceled') });
    const save = createFileSaver({ isNative: () => true, loadNative: async () => native.modules, download: vi.fn() });

    expect(await save(file)).toBe('cancelled');
  });

  it('otro fallo al compartir sí se informa', async () => {
    const native = fakeNative({ shareError: new Error('No Activity found') });
    const save = createFileSaver({ isNative: () => true, loadNative: async () => native.modules, download: vi.fn() });

    await expect(save(file)).rejects.toThrow('No Activity found');
  });
});

describe('guardar un archivo binario (base64)', () => {
  it('en el navegador lo descarga', async () => {
    const download = vi.fn();
    const loadNative = vi.fn();
    const save = createFileSaver({ isNative: () => false, loadNative, download });

    expect(await save(pdfFile)).toBe('downloaded');
    expect(download).toHaveBeenCalledWith(pdfFile);
    expect(loadNative).not.toHaveBeenCalled();
  });

  it('en la app escribe los bytes: le pasa el base64 al plugin sin indicar codificación', async () => {
    const native = fakeNative();

    expect(await nativeSaver(native)(pdfFile)).toBe('shared');

    const written = native.calls.find(([name]) => name === 'writeFile')[1];
    expect(written).toMatchObject({ data: pdfFile.base64, directory: 'CACHE', recursive: true });
    // Con `encoding` el plugin escribiría el texto del base64 en vez del PDF.
    expect(written).not.toHaveProperty('encoding');
    expect(written.path.endsWith(`/${pdfFile.fileName}`)).toBe(true);
  });

  it('en la app queda solo ese archivo en la carpeta y es el que se comparte', async () => {
    const native = fakeNative();

    await nativeSaver(native)(pdfFile);

    expect([...native.folder]).toEqual([pdfFile.fileName]);
    const written = native.calls.find(([name]) => name === 'writeFile')[1];
    const shared = native.calls.find(([name]) => name === 'share')[1];
    expect(shared.files).toEqual([`file:///cache/${written.path}`]);
    expect(shared.title).toBe(pdfFile.fileName);
  });

  it('un backup exportado después reemplaza al extracto en la carpeta', async () => {
    const native = fakeNative();
    const save = nativeSaver(native);

    await save(pdfFile);
    await save(file);

    expect([...native.folder]).toEqual([file.fileName]);
  });

  it('cancelar el menú de compartir tampoco es un error', async () => {
    const native = fakeNative({ shareError: new Error('Share canceled') });

    expect(await nativeSaver(native)(pdfFile)).toBe('cancelled');
  });
});

describe('título del menú de compartir', () => {
  it('usa el que indica el archivo', async () => {
    const native = fakeNative();

    await nativeSaver(native)({ ...pdfFile, shareTitle: 'Guardar o enviar el extracto' });

    expect(native.calls.find(([name]) => name === 'share')[1].dialogTitle).toBe('Guardar o enviar el extracto');
  });

  it('si no indica ninguno usa uno genérico', async () => {
    const native = fakeNative();

    await nativeSaver(native)(pdfFile);

    expect(native.calls.find(([name]) => name === 'share')[1].dialogTitle).toBe('Guardar o enviar el archivo');
  });
});

describe('archivo sin contenido', () => {
  const emptyFile = { fileName: 'vacio.pdf', mimeType: 'application/pdf' };

  it('no se descarga', async () => {
    const download = vi.fn();
    const save = createFileSaver({ isNative: () => false, loadNative: vi.fn(), download });

    await expect(save(emptyFile)).rejects.toThrow('El archivo no tiene contenido');
    expect(download).not.toHaveBeenCalled();
  });

  it('no se escribe ni se comparte en la app', async () => {
    const native = fakeNative();

    await expect(nativeSaver(native)(emptyFile)).rejects.toThrow('El archivo no tiene contenido');
    expect(native.calls).toEqual([]);
  });
});

describe('contenido que se descarga en el navegador', () => {
  it('un archivo en base64 se descarga con sus bytes originales', async () => {
    const blob = fileBlob(pdfFile);

    expect(blob.type).toBe('application/pdf');
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual(PDF_BYTES);
  });

  it('un archivo de texto se descarga tal cual', async () => {
    const blob = fileBlob(file);

    expect(blob.type).toBe('application/json');
    expect(await blob.text()).toBe(file.text);
  });
});

describe('los archivos exportados no quedan guardados de más', () => {
  const cleaner = (native) =>
    createExportCleaner({ isNative: () => true, loadNative: async () => native.modules, now: () => NOW });

  it('si se compartió, el archivo queda para que la otra app pueda leerlo', async () => {
    const native = fakeNative();

    expect(await nativeSaver(native)(file)).toBe('shared');
    expect([...native.folder]).toEqual([file.fileName]);
  });

  // El plugin informa "cancelado" también cuando el destino elegido se abre
  // como un diálogo: borrar ahí podría cortar una copia que se está guardando.
  it('si el menú informa que se canceló, el archivo tampoco se borra en ese momento', async () => {
    const native = fakeNative({ shareError: new Error('Share canceled') });

    expect(await nativeSaver(native)(file)).toBe('cancelled');
    expect([...native.folder]).toEqual([file.fileName]);
  });

  it('al arrancar la app se borran los exportados de más de una hora', async () => {
    const native = fakeNative();
    native.folder.add('extracto-viejo.pdf');
    native.modifiedAt.set(OLD_BACKUP, NOW - 61 * MINUTE_MS);
    native.modifiedAt.set('extracto-viejo.pdf', NOW - 3 * 24 * 60 * MINUTE_MS);

    await cleaner(native)();
    expect([...native.folder]).toEqual([]);
    const deleted = native.calls.filter(([name]) => name === 'deleteFile').map(([, options]) => options);
    expect(deleted).toEqual([
      { path: `exportados/${OLD_BACKUP}`, directory: 'CACHE' },
      { path: 'exportados/extracto-viejo.pdf', directory: 'CACHE' },
    ]);
  });

  it('exportar y volver a abrir la app enseguida conserva el archivo recién exportado', async () => {
    const native = fakeNative();

    await nativeSaver(native)(file);
    await cleaner(native)();
    expect([...native.folder]).toEqual([file.fileName]);
  });

  it('un exportado reciente se conserva: la otra app puede estar leyéndolo', async () => {
    const native = fakeNative();
    native.folder.add('extracto-reciente.pdf');
    native.modifiedAt.set(OLD_BACKUP, NOW - 61 * MINUTE_MS);
    native.modifiedAt.set('extracto-reciente.pdf', NOW - 59 * MINUTE_MS);

    await cleaner(native)();
    expect([...native.folder]).toEqual(['extracto-reciente.pdf']);
  });

  it('un exportado sin fecha de modificación se borra', async () => {
    const native = fakeNative();
    native.modules.Filesystem.readdir
      .mockResolvedValueOnce({ files: [{ name: EXPORT_FOLDER }] })
      .mockResolvedValueOnce({ files: [{ name: OLD_BACKUP }] });

    await cleaner(native)();
    expect([...native.folder]).toEqual([]);
  });

  it('si la carpeta todavía no existe no intenta leerla ni borra nada', async () => {
    const native = fakeNative({ hasExportFolder: false });

    await expect(cleaner(native)()).resolves.toBeUndefined();
    const listed = native.calls.filter(([name]) => name === 'readdir').map(([, options]) => options.path);
    expect(listed).toEqual(['']);
    expect(native.modules.Filesystem.deleteFile).not.toHaveBeenCalled();
  });

  it('un fallo al leer la caché no se oculta', async () => {
    const native = fakeNative();
    native.modules.Filesystem.readdir.mockRejectedValueOnce(new Error('sin acceso'));

    await expect(cleaner(native)()).rejects.toThrow('sin acceso');
  });

  it('en el navegador no hace nada', async () => {
    const loadNative = vi.fn();

    await createExportCleaner({ isNative: () => false, loadNative })();
    expect(loadNative).not.toHaveBeenCalled();
  });
});
