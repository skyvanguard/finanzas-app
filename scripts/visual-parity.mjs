// Paridad visual entre dos builds de la PWA.
// Uso: npm run parity -- <distA> <distB> <outDir> [backup.json a importar]
// Requiere Microsoft Edge instalado (se usa como navegador headless).
// Sirve cada dist en un puerto propio, siembra los mismos datos, congela la fecha,
// recorre las vistas y compara capturas píxel a píxel.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile, stat, rm } from 'node:fs/promises';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';

const [distA, distB, outDir, seedPath] = process.argv.slice(2);
if (!distA || !distB || !outDir) {
  console.error('Uso: npm run parity -- <distA> <distB> <outDir> [backup.json a importar]');
  process.exit(1);
}

const FIXED_NOW = new Date('2026-11-28T15:00:00-03:00');
const VIEWPORT = { width: 390, height: 844 };
const SETTLE_MS = 700;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
};
// La pestaña de la vista `loans` se llama "Pagos" desde la 1.5.0 y "Préstamos"
// en los builds anteriores (donde además muestra otra cosa: contra uno de esos,
// esa captura difiere a propósito).
const VIEWS = [
  ['Inicio', 'dashboard'], ['Historial', 'transactions'], ['Cuentas', 'accounts'],
  ['Categ.', 'categories'], [/^(Pagos|Préstamos)$/, 'loans'], ['Ajustes', 'settings'],
];

const serve = (root) => new Promise((ok) => {
  const base = resolve(root);
  const server = createServer(async (req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file = normalize(join(base, url === '/' ? 'index.html' : url));
    if (!file.startsWith(base + sep)) { res.writeHead(403); res.end(); return; }
    try { if (!(await stat(file)).isFile()) throw new Error('dir'); } catch { file = join(base, 'index.html'); }
    try {
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404); res.end(); }
  });
  server.listen(0, '127.0.0.1', () => ok({ server, port: server.address().port }));
});

// Carga los datos de prueba con "Importar" en Ajustes, como lo haría el usuario:
// la app ya no trae datos empaquetados. Se importa sin `settings` para que un
// fondo de pantalla o tema del archivo no afecte la comparación.
async function seedByImport(page, seedFile) {
  const backup = JSON.parse(await readFile(seedFile, 'utf-8'));
  delete backup.settings;
  // En la carpeta temporal del sistema: si el proceso se corta, no queda en outDir.
  const sanitized = join(tmpdir(), `parity-seed-${process.pid}.json`);
  await writeFile(sanitized, JSON.stringify(backup));
  page.on('dialog', (dialog) => dialog.accept());
  await page.locator('nav button', { hasText: 'Ajustes' }).click();
  try {
    await page.locator('input[type="file"][accept*="json"]').setInputFiles(sanitized);
  } finally {
    // La copia puede tener datos reales: no se deja en la carpeta de salida.
    await rm(sanitized, { force: true });
  }
  // Las versiones nuevas recargan la página después de importar.
  await page.waitForTimeout(1500);
  await page.locator('nav button', { hasText: 'Inicio' }).waitFor({ timeout: 15000 });
}

async function capture(browser, dist, label) {
  const { server, port } = await serve(dist);
  const context = await browser.newContext({
    viewport: VIEWPORT, deviceScaleFactor: 1, locale: 'es-PY',
    timezoneId: 'America/Asuncion', serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.clock.setFixedTime(FIXED_NOW);
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());

  const shots = {};
  const snap = async (name) => {
    await page.waitForTimeout(SETTLE_MS);
    shots[name] = await page.screenshot({ fullPage: true, animations: 'disabled' });
    await writeFile(join(outDir, `${label}-${name}.png`), shots[name]);
  };

  await page.goto(`http://127.0.0.1:${port}/`);
  await page.locator('nav button', { hasText: 'Inicio' }).waitFor({ timeout: 15000 });
  if (seedPath) await seedByImport(page, seedPath);
  for (const [navLabel, name] of VIEWS) {
    await page.locator('nav button', { hasText: navLabel }).click();
    await snap(name);
  }
  await page.locator('nav button', { hasText: 'Inicio' }).click();
  await page.locator('button.fab-nu').click();
  await snap('add-transaction');

  await context.close();
  server.close();
  return { shots, errors };
}

function compare(bufA, bufB, diffPath) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  if (a.width !== b.width || a.height !== b.height) {
    return { sizeA: `${a.width}x${a.height}`, sizeB: `${b.width}x${b.height}`, diffPixels: null };
  }
  const diff = new PNG({ width: a.width, height: a.height });
  const diffPixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
  return writeFile(diffPath, PNG.sync.write(diff)).then(() => ({ size: `${a.width}x${a.height}`, diffPixels }));
}

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  const A = await capture(browser, distA, 'A');
  const B = await capture(browser, distB, 'B');
  const report = { errorsA: A.errors, errorsB: B.errors, views: {} };
  for (const name of Object.keys(A.shots)) {
    report.views[name] = B.shots[name]
      ? await compare(A.shots[name], B.shots[name], join(outDir, `diff-${name}.png`))
      : { missingInB: true };
  }
  await writeFile(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
