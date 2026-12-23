import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Modo "android": build para empaquetar en la APK con Capacitor.
// - Sale a dist-android/ (no a dist/, que es el build web).
// - Sin service worker ni manifest: la app nativa ya trae todo adentro y un
//   service worker dentro del WebView solo puede servir contenido viejo.
const ANDROID_MODE = 'android'

const pwa = VitePWA({
  registerType: 'autoUpdate',
  includeAssets: ['icon-192.png', 'bg.jpg'],
  manifest: {
    name: 'Finanzas Personales',
    short_name: 'Finanzas',
    description: 'Control de finanzas personales',
    theme_color: '#1e40af',
    background_color: '#0f172a',
    display: 'standalone',
    orientation: 'portrait',
    scope: '/',
    start_url: '/',
    icons: [
      { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  },
  workbox: {
    // woff2: la tipografía va empaquetada, no se baja de internet.
    globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,webp,woff2}'],
    // Partes opcionales de jsPDF (SVG y HTML saneado) que la app nunca usa:
    // no vale la pena precargarlas.
    globIgnores: ['**/purify.es-*.js', '**/index.es-*.js']
  }
})

export default defineConfig(({ mode }) => {
  const isAndroid = mode === ANDROID_MODE
  return {
    plugins: [react(), tailwindcss(), ...(isAndroid ? [] : [pwa])],
    build: { outDir: isAndroid ? 'dist-android' : 'dist' }
  }
})
