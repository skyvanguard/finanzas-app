import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// Overrides globales inyectados en tiempo de ejecución: vuelven translúcidos los
// fondos y bordes oscuros de Tailwind para que se vea el fondo de pantalla, y
// estilizan el control deslizante de brillo.
const runtimeOverrides = document.createElement('style');
runtimeOverrides.textContent = `
[class*="bg-[#1a1a1a]"] { background: rgba(26,26,26,0.8) !important; }
[class*="bg-[#121212]"] { background: rgba(18,18,18,0.75) !important; }
[class*="bg-[#262626]"] { background: rgba(38,38,38,0.85) !important; }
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
  background: #8b5cf6;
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
