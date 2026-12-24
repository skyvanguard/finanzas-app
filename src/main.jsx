import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Tipografía Inter empaquetada con la app: no se baja de internet, así se ve
// igual sin conexión y la app no hace pedidos a terceros.
import '@fontsource-variable/inter/wght.css';
import './index.css';
import App from './App';
import { clearExportedFiles } from './platform/saveFile';

// Un backup o extracto exportado solo tiene que vivir hasta que la otra app lo
// lee: al arrancar se borran los exportados de más de una hora.
clearExportedFiles().catch((error) => console.error('No se pudieron borrar los archivos exportados:', error));

// Overrides globales inyectados en tiempo de ejecución: vuelven translúcidos los
// fondos y bordes oscuros de Tailwind para que se vea el fondo de pantalla, y
// estilizan el control deslizante de brillo. `--surface-boost` los vuelve un poco
// más opacos cuando el fondo está muy brillante (ver `surfaceBoost`).
const runtimeOverrides = document.createElement('style');
runtimeOverrides.textContent = `
[class*="bg-[#1a1a1a]"] { background: rgba(26,26,26,calc(0.8 + var(--surface-boost))) !important; }
[class*="bg-[#121212]"] { background: rgba(18,18,18,calc(0.75 + var(--surface-boost))) !important; }
[class*="bg-[#262626]"] { background: rgba(38,38,38,calc(0.85 + var(--surface-boost))) !important; }
[class*="divide-"] > :not(:last-child) { border-color: rgba(255,255,255,0.15) !important; }
[class*="border-[#262626]"] { border-color: rgba(255,255,255,0.15) !important; }
[class*="border-[#2a2a2a]"] { border-color: rgba(255,255,255,0.15) !important; }
.border-t[class*="border-["] { border-color: rgba(255,255,255,0.15) !important; }
.border-b[class*="border-["] { border-color: rgba(255,255,255,0.15) !important; }
input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--color-primary);
  border: 3px solid #fff;
  box-shadow: 0 2px 6px rgba(0,0,0,0.3);
  cursor: pointer;
}
`;
document.head.appendChild(runtimeOverrides);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
