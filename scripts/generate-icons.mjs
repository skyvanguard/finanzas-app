// Genera todos los íconos y pantallas de inicio a partir de los SVG de assets/.
// Uso, desde finanzas-app/:  npm run icons
//
// Necesita Microsoft Edge (lo usa playwright-core para dibujar los SVG).
// Entre una corrida y otra, algunas pantallas de inicio pueden cambiar de forma
// imperceptible (el suavizado del navegador no es siempre igual): si los SVG no
// cambiaron, esas diferencias no hace falta guardarlas.
// Fuentes:
//   assets/icon-foreground.svg   capa frontal del ícono adaptable (108dp)
//   assets/icon-background.svg   fondo del ícono adaptable
//   assets/icon-monochrome.svg   capa para íconos con tema (Android 13+)
import { chromium } from 'playwright-core';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = join(ROOT, 'assets');
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res');
const PUBLIC = join(ROOT, 'public');

// Un ícono adaptable mide 108dp; el lanzador muestra los 72dp del centro.
const ADAPTIVE_DP = 108;
const VISIBLE_DP = 72;
const LEGACY_DP = 48;
// Píxeles por dp de cada densidad de Android.
const DENSITIES = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// Esquinas del ícono "cuadrado" (22% del lado), parecido al de los lanzadores.
const SQUIRCLE_RADIUS = '22%';
const CIRCLE_RADIUS = '50%';
const SPLASH_BACKGROUND = '#121212';
// Lado del ícono en la pantalla de inicio, como fracción del lado corto.
const SPLASH_ICON_SHARE = 0.26;
// Un ícono "maskable" de la web debe tener el dibujo en el 80% central:
// se recorta un poco menos que en Android.
const MASKABLE_VISIBLE_DP = 90;

const dataUrl = (name) =>
  `data:image/svg+xml;base64,${readFileSync(join(ASSETS, name)).toString('base64')}`;
const LAYERS = {
  foreground: dataUrl('icon-foreground.svg'),
  background: dataUrl('icon-background.svg'),
  monochrome: dataUrl('icon-monochrome.svg'),
};

const page = (body, background = 'transparent') =>
  `<!doctype html><html><body style="margin:0;background:${background}">${body}</body></html>`;

// Una sola capa a tamaño completo (para los recursos del ícono adaptable).
const layerHtml = (layer, size) =>
  page(`<img src="${LAYERS[layer]}" style="display:block;width:${size}px;height:${size}px">`);

// Fondo + frente recortados como los muestra un lanzador.
const composedIcon = (size, { radius, visibleDp = VISIBLE_DP }) => {
  // Margen que se recorta de cada lado, en píxeles enteros: con medios píxeles
  // el navegador no dibuja siempre igual y la imagen cambia entre corridas.
  const cropped = Math.round((size * (ADAPTIVE_DP / visibleDp - 1)) / 2);
  const full = size + 2 * cropped;
  const layer = (name) =>
    `<img src="${LAYERS[name]}" style="position:absolute;left:${-cropped}px;top:${-cropped}px;width:${full}px;height:${full}px">`;
  return `<div style="position:relative;width:${size}px;height:${size}px;overflow:hidden;border-radius:${radius}">${layer('background')}${layer('foreground')}</div>`;
};

const splashHtml = (width, height) => {
  // Lado par, para que el ícono quede centrado en píxeles enteros.
  const side = 2 * Math.round((Math.min(width, height) * SPLASH_ICON_SHARE) / 2);
  return page(
    `<div style="width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center">${composedIcon(side, { radius: SQUIRCLE_RADIUS })}</div>`,
    SPLASH_BACKGROUND,
  );
};

const pngSize = (file) => {
  const { width, height } = PNG.sync.read(readFileSync(file));
  return { width, height };
};

// Lista de archivos a generar: { file, width, height, html, transparent }.
const jobs = [];
const add = (file, width, height, html, transparent = true) => jobs.push({ file, width, height, html, transparent });

for (const [density, scale] of Object.entries(DENSITIES)) {
  const folder = join(RES, `mipmap-${density}`);
  const adaptive = Math.round(ADAPTIVE_DP * scale);
  const legacy = Math.round(LEGACY_DP * scale);
  add(join(folder, 'ic_launcher_foreground.png'), adaptive, adaptive, layerHtml('foreground', adaptive));
  add(join(folder, 'ic_launcher_background.png'), adaptive, adaptive, layerHtml('background', adaptive), false);
  add(join(folder, 'ic_launcher_monochrome.png'), adaptive, adaptive, layerHtml('monochrome', adaptive));
  // Íconos fijos para lanzadores que no usan el adaptable.
  add(join(folder, 'ic_launcher.png'), legacy, legacy, page(composedIcon(legacy, { radius: SQUIRCLE_RADIUS })));
  add(join(folder, 'ic_launcher_round.png'), legacy, legacy, page(composedIcon(legacy, { radius: CIRCLE_RADIUS })));
}

// Pantallas de inicio: se regeneran con el tamaño que ya tiene cada una.
for (const folder of readdirSync(RES).filter((name) => name.startsWith('drawable'))) {
  const file = join(RES, folder, 'splash.png');
  let size;
  try {
    size = pngSize(file);
  } catch (error) {
    if (error.code === 'ENOENT') continue; // carpeta drawable sin pantalla de inicio
    throw new Error(`No se pudo leer ${file}`, { cause: error });
  }
  add(file, size.width, size.height, splashHtml(size.width, size.height), false);
}

// Íconos de la versión web (pestaña del navegador y manifest).
add(join(PUBLIC, 'icon-192.png'), 192, 192, page(composedIcon(192, { radius: SQUIRCLE_RADIUS })));
add(join(PUBLIC, 'icon-512.png'), 512, 512, page(composedIcon(512, { radius: SQUIRCLE_RADIUS })));
add(join(PUBLIC, 'icon-maskable-512.png'), 512, 512, page(composedIcon(512, { radius: '0', visibleDp: MASKABLE_VISIBLE_DP })), false);

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const tab = await browser.newPage({ deviceScaleFactor: 1 });
  for (const { file, width, height, html, transparent } of jobs) {
    await tab.setViewportSize({ width, height });
    await tab.setContent(html, { waitUntil: 'load' });
    // Un SVG mal formado no impide que la página cargue: sin esta comprobación
    // se guardaría el dibujo de "imagen rota" sobre el ícono.
    await tab.evaluate(() => Promise.all([...document.images].map((image) => image.decode())));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, await tab.screenshot({ omitBackground: transparent, clip: { x: 0, y: 0, width, height } }));
  }
} finally {
  await browser.close();
}
console.log(`${jobs.length} imágenes generadas`);
