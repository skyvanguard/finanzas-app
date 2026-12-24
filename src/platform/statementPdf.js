// Extracto en PDF: arma el HTML del extracto fuera de pantalla, lo reparte en
// hojas A4, convierte cada hoja en una imagen (html2canvas) y las junta en un
// PDF vertical (jsPDF). Todo se hace en el dispositivo: no se pide nada a internet.
//
// html2canvas y jsPDF pesan varios cientos de KB, así que se cargan recién
// cuando se pide un extracto y no al abrir la app.
//
// El HTML es una hoja con una lista de bloques (ver `statementBlocks`). Cada
// página del PDF se dibuja por separado y con bloques enteros:
// - ningún movimiento queda cortado entre dos páginas;
// - cada imagen mide una página, por largo que sea el extracto (una sola
//   imagen de todo no entra en un canvas con cientos de movimientos). El PDF
//   igual crece con cada página: uno de miles de movimientos pesa decenas de MB.
//
// Las páginas se guardan como JPEG. jsPDF copia un JPEG tal cual, mientras que
// un PNG lo descomprime y lo vuelve a comprimir en JavaScript: con PNG, dos
// tercios del tiempo de un extracto largo se iban en eso.
import { BusinessRuleError } from '../domain/errors';
import {
  CONTINUATION_ATTRIBUTE,
  STATEMENT_ABORTED,
  buildStatement,
  generatedAtLabel,
  periodLabel,
  rangeLabel,
  scopeLabel,
  statementFileName,
  statementHtml,
} from '../domain/statement';
import { saveBase64File } from './saveFile';

// Ancho en píxeles CSS con el que se dibuja el extracto; equivale al ancho de la hoja A4.
const SHEET_WIDTH_PX = 820;
// Cada píxel CSS se dibuja con 2x2 píxeles para que el texto salga nítido.
const RENDER_SCALE = 2;
const BACKGROUND_COLOR = '#ffffff';
const PAGE_IMAGE_MIME_TYPE = 'image/jpeg';
const PAGE_IMAGE_FORMAT = 'JPEG';
// Calidad del JPEG de cada página. Con 0.8 el texto sale limpio y la página
// pesa lo mismo que pesaba en PNG (unos 165 KB); más calidad solo suma peso.
const PAGE_IMAGE_QUALITY = 0.8;
const PDF_MIME_TYPE = 'application/pdf';
const SHARE_TITLE = 'Guardar o enviar el extracto';
const BASE64_MARKER = ';base64,';
// Clase del iframe donde html2canvas copia el documento para dibujarlo.
const HTML2CANVAS_CONTAINER = '.html2canvas-container';
const ALREADY_GENERATING_TEXT = 'Ya se está generando un extracto. Esperá a que termine.';
const ABORT_ERROR_NAME = 'AbortError';

// Cancelar es un pedido de quien llama (su `AbortSignal`): se atiende entre una
// página y la siguiente, y corta con un error de nombre "AbortError".
const throwIfAborted = (signal) => {
  if (signal?.aborted) throw new DOMException('Se canceló el extracto', ABORT_ERROR_NAME);
};
const isAbortError = (error) => error?.name === ABORT_ERROR_NAME;
// Deja que la pantalla se actualice y atienda los toques pendientes.
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Reparte bloques en páginas, en orden y sin partir ninguno: cuando un bloque
 * no entra en lo que queda de la página, pasa entero a la siguiente. Un bloque
 * más alto que una página va solo en la suya.
 * @param {number[]} heights alto de cada bloque, con la separación que lo sigue
 * @param {number} capacity alto útil de una página, en la misma unidad
 * @returns {number[][]} por cada página, los índices de sus bloques
 */
export const paginateBlocks = (heights, capacity) =>
  heights.reduce(
    ({ pages, used }, height, index) => {
      const fits = pages.length > 0 && used + height <= capacity;
      if (!fits) return { pages: [...pages, [index]], used: height };
      const current = pages[pages.length - 1];
      return { pages: [...pages.slice(0, -1), [...current, index]], used: used + height };
    },
    { pages: [], used: 0 },
  ).pages;

const loadPdfLibraries = async () => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  return { html2canvas, jsPDF };
};

// El HTML viene de `statementHtml`, que escapa todo texto del usuario.
const mountOffscreen = (html) => {
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${SHEET_WIDTH_PX}px;background:${BACKGROUND_COLOR};z-index:-1;`;
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
};

// html2canvas mide la línea de base de cada tipografía con un <img> dentro de
// un <div> que agrega al final de <body>. El reset de Tailwind vuelve `block` a
// las imágenes y esa medida sale mal: todo el texto se dibuja varios píxeles
// más abajo. Mientras se genera el PDF, esa imagen vuelve a ir en línea.
// Devuelve la función que quita el arreglo.
const fixFontMetrics = () => {
  const style = document.createElement('style');
  style.textContent = 'body > div:not(#root) img { display: inline-block; }';
  document.head.appendChild(style);
  return () => style.remove();
};

// Espera la tipografía del extracto. La app ya la usa, pero viene partida en
// tramos de caracteres y los de algunos símbolos (›, −) pueden faltar.
const waitForFonts = async (host) => {
  // Leer una medida obliga al navegador a calcular el diseño y pedir lo que falte.
  void host.offsetHeight;
  if (document.fonts?.ready) await document.fonts.ready;
};

// Alto que ocupa cada bloque dentro de la hoja: hasta donde empieza el
// siguiente (incluye la separación entre los dos); el último, su propio alto.
const blockHeights = (blocks) =>
  blocks.map((block, index) =>
    index < blocks.length - 1 ? blocks[index + 1].offsetTop - block.offsetTop : block.offsetHeight,
  );

// Título "(continuación)" de un bloque: lo llevan, oculto, los movimientos que
// no son el primero de su día.
const continuationTitleOf = (block) => {
  const title = block.firstElementChild;
  return title?.hasAttribute(CONTINUATION_ATTRIBUTE) ? title : null;
};

// Alto que ocupa un título "(continuación)" al mostrarse, con su separación.
// Están ocultos, así que se muestra uno un momento para medirlo.
const continuationHeight = (blocks) => {
  const title = blocks.map(continuationTitleOf).find(Boolean);
  if (!title) return 0;
  title.style.display = 'block';
  const height = title.offsetHeight + parseFloat(getComputedStyle(title).marginBottom);
  title.style.display = 'none';
  return height;
};

// Primer bloque de una página que no es la primera: arriba alcanza con el
// margen de la hoja y, si la página empieza a mitad de un día, dice cuál.
const startPageWith = (block) => {
  block.style.marginTop = '0';
  const title = continuationTitleOf(block);
  if (title) title.style.display = 'block';
};

// Reemplaza la hoja única por una hoja por página, cada una con sus bloques.
const splitIntoPages = (host, pageHeightPx) => {
  const sheet = host.firstElementChild;
  const blocks = sheet ? [...sheet.children] : [];
  if (blocks.length === 0) throw new Error('El extracto no tiene contenido para dibujar');

  const { paddingTop, paddingBottom } = getComputedStyle(sheet);
  // En todas las páginas se guarda lugar para un título de continuación.
  const capacity = pageHeightPx - parseFloat(paddingTop) - parseFloat(paddingBottom) - continuationHeight(blocks);
  // Se mide todo antes de mover nada: mover un bloque cambia el alto de los demás.
  const pages = paginateBlocks(blockHeights(blocks), capacity).map((blockIndexes, pageIndex) => {
    // Copia de la hoja sin contenido: mismos márgenes, tipografía y fondo.
    const page = sheet.cloneNode(false);
    page.style.boxSizing = 'border-box';
    page.style.minHeight = `${pageHeightPx}px`;
    blockIndexes.forEach((blockIndex) => page.appendChild(blocks[blockIndex]));
    if (pageIndex > 0) startPageWith(page.firstElementChild);
    return page;
  });
  sheet.replaceWith(...pages);
  return pages;
};

/**
 * Convierte el HTML de un extracto en un PDF A4 vertical.
 * @param {string} html una hoja con los bloques del extracto (`statementHtml`)
 * @param {{
 *   onProgress?: (progress: { page: number, pageCount: number }) => void,
 *   signal?: AbortSignal,
 * }} [options] `onProgress` avisa cuántas páginas van dibujadas (de 0 a
 *   `pageCount`; con `page === pageCount` ya no se puede cancelar) y no debe
 *   lanzar; `signal` permite cancelar: se rechaza con un "AbortError"
 * @returns {Promise<string>} el PDF en base64
 */
export const renderPdfBase64 = async (html, { onProgress = () => {}, signal } = {}) => {
  throwIfAborted(signal);
  const { html2canvas, jsPDF } = await loadPdfLibraries();
  const host = mountOffscreen(html);
  const removeFontMetricsFix = fixFontMetrics();
  try {
    await waitForFonts(host);
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const mmPerPx = pageWidthMm / host.offsetWidth;
    // Entero, para que cada hoja mida píxeles exactos.
    const pageHeightPx = Math.floor(pdf.internal.pageSize.getHeight() / mmPerPx);
    const pages = splitIntoPages(host, pageHeightPx);

    for (const [index, page] of pages.entries()) {
      throwIfAborted(signal);
      onProgress({ page: index, pageCount: pages.length });
      // Una página por vez, a propósito: así nunca hay más de una imagen en memoria.
      const canvas = await html2canvas(page, {
        scale: RENDER_SCALE,
        backgroundColor: BACKGROUND_COLOR,
        logging: false,
        // html2canvas copia el documento entero para dibujar: ni el resto de la
        // app ni las otras páginas hacen falta.
        ignoreElements: (element) =>
          (element.parentElement === document.body && element !== host) ||
          (element.parentElement === host && element !== page),
      });
      // Una hoja con un bloque más alto que la página se achica hasta que entre, centrada.
      const fit = Math.min(1, pageHeightPx / page.offsetHeight);
      const imageWidthMm = pageWidthMm * fit;
      if (index > 0) pdf.addPage();
      pdf.addImage(
        canvas.toDataURL(PAGE_IMAGE_MIME_TYPE, PAGE_IMAGE_QUALITY),
        PAGE_IMAGE_FORMAT,
        (pageWidthMm - imageWidthMm) / 2,
        0,
        imageWidthMm,
        page.offsetHeight * mmPerPx * fit,
        undefined,
        'FAST',
      );
      // Suelta la memoria del canvas sin esperar al recolector de basura.
      canvas.width = 0;
      canvas.height = 0;
    }

    onProgress({ page: pages.length, pageCount: pages.length });
    // Armar el archivo bloquea la pantalla. Antes se cede un turno, para que
    // llegue a mostrarse que ya no se cancela y para atender un "Cancelar"
    // tocado justo antes.
    await nextTurn();
    throwIfAborted(signal);
    const dataUri = pdf.output('datauristring');
    return dataUri.slice(dataUri.indexOf(BASE64_MARKER) + BASE64_MARKER.length);
  } finally {
    removeFontMetricsFix();
    host.remove();
    // Si html2canvas falla a mitad de camino deja su copia del documento
    // (con los movimientos) dentro de un iframe oculto.
    document.querySelectorAll(HTML2CANVAS_CONTAINER).forEach((leftover) => leftover.remove());
  }
};

/**
 * @param {{
 *   renderPdf: (html: string, options: { onProgress?: Function, signal?: AbortSignal }) => Promise<string>,
 *   saveFile: (file: { fileName: string, base64: string, mimeType: string, shareTitle: string }) => Promise<'downloaded' | 'shared' | 'cancelled'>,
 *   getNow: () => Date,
 * }} platform cómo se dibuja y se guarda el PDF; en los tests se reemplaza por dobles
 * @returns {(request: {
 *   transactions: object[], accounts: object[], categories: object[],
 *   period: string,
 *   range: { start: string, end: string },
 *   scope: { type: string, accountId?: number, subaccountId?: number },
 *   onProgress?: (progress: { page: number, pageCount: number }) => void,
 *   signal?: AbortSignal,
 * }) => Promise<{ count: number, outcome: 'downloaded' | 'shared' | 'cancelled' | 'aborted' | null }>}
 *   genera el extracto y lo guarda. `count` es la cantidad de movimientos; si
 *   es 0 no se genera nada y `outcome` es null. `'cancelled'` es que se cerró
 *   el menú de compartir; `'aborted'`, que se canceló con `signal` antes de
 *   guardar nada. Si ya hay otro extracto en curso lanza un `BusinessRuleError`.
 */
export const createStatementDownloader = ({ renderPdf, saveFile, getNow }) => {
  // Un extracto por vez, aunque la pantalla que lo pidió ya se haya cerrado (la
  // barra de navegación sigue activa mientras se genera): dos a la vez
  // comparten el arreglo de tipografías y la carpeta de exportados.
  let isGenerating = false;

  return async ({ transactions, accounts, categories, period, range, scope, onProgress, signal }) => {
    const statement = buildStatement({ transactions, accounts, categories, range, scope });
    if (statement.count === 0) return { count: 0, outcome: null };
    if (isGenerating) throw new BusinessRuleError(ALREADY_GENERATING_TEXT);

    isGenerating = true;
    try {
      const accountLabel = scopeLabel(scope, accounts);
      const html = statementHtml({
        ...statement,
        meta: {
          periodLabel: periodLabel(period),
          rangeLabel: rangeLabel(range),
          scopeLabel: accountLabel,
          generatedAt: generatedAtLabel(getNow()),
        },
      });
      const base64 = await renderPdf(html, { onProgress, signal });
      throwIfAborted(signal);
      const outcome = await saveFile({
        fileName: statementFileName(accountLabel, range),
        base64,
        mimeType: PDF_MIME_TYPE,
        shareTitle: SHARE_TITLE,
      });
      return { count: statement.count, outcome };
    } catch (error) {
      // Solo es una cancelación si la pidió quien llama: un "AbortError" de otro
      // origen es un fallo y se informa como tal.
      if (signal?.aborted && isAbortError(error)) return { count: statement.count, outcome: STATEMENT_ABORTED };
      throw error;
    } finally {
      isGenerating = false;
    }
  };
};

export const downloadStatement = createStatementDownloader({
  renderPdf: renderPdfBase64,
  saveFile: saveBase64File,
  getNow: () => new Date(),
});
