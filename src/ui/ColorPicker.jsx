import { useState } from 'react';
import { Check } from 'lucide-react';
import { FAMILIES_PER_BLOCK, extraSwatchFor, isColorTaken, isSameColor, paletteGrid } from './colorChoice';

const SWATCHES = paletteGrid();
const GRID_STYLE = { gridTemplateColumns: `repeat(${FAMILIES_PER_BLOCK}, minmax(0, 1fr))` };
const FULL_ROW = { gridColumn: '1 / -1' };

function Swatch({ swatch, value, usedColors, onChange, className = '' }) {
  const isSelected = isSameColor(swatch.color, value);
  const isTaken = !isSelected && isColorTaken(swatch.color, usedColors);
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-label={isTaken ? `${swatch.label}, ya usado` : swatch.label}
      onClick={() => onChange(swatch.color)}
      className={`color-swatch ${isSelected ? 'color-swatch-selected' : ''} ${className}`}
      style={{ background: swatch.color }}
    >
      {isSelected && <Check size={16} strokeWidth={3} className="color-swatch-mark" />}
      {isTaken && <span className="color-swatch-taken" />}
    </button>
  );
}

// Grilla para elegir un color: cada columna es una familia, en tres tonos.
// - Marca con un punto los colores que ya usa otro elemento (otra categoría,
//   otra subdivisión) y avisa si el elegido es uno de esos.
// - Si el color que tenía el elemento no es de la paleta (viene de antes o de
//   un backup), lo ofrece aparte, arriba, para poder conservarlo.
export function ColorPicker({ value, onChange, usedColors = [], label = 'Color' }) {
  // El color con el que se abrió el selector: no cambia mientras se elige.
  const [initialValue] = useState(value);
  const extraSwatch = extraSwatchFor(initialValue);
  const hasUsedColors = SWATCHES.some((swatch) => isColorTaken(swatch.color, usedColors));
  const isValueTaken = isColorTaken(value, usedColors);

  return (
    <div>
      <p className="text-soft text-sm mb-3">{label}</p>
      <div role="group" aria-label={label} className="grid gap-2" style={GRID_STYLE}>
        {extraSwatch && (
          <div className="flex items-center gap-3 mb-1" style={FULL_ROW}>
            <Swatch
              swatch={extraSwatch}
              value={value}
              usedColors={usedColors}
              onChange={onChange}
              className="w-9 shrink-0"
            />
            <span className="text-muted text-xs">Color anterior (ya no está en la paleta)</span>
          </div>
        )}
        {SWATCHES.map((swatch) => (
          <Swatch key={swatch.color} swatch={swatch} value={value} usedColors={usedColors} onChange={onChange} />
        ))}
      </div>
      {hasUsedColors && (
        <p className="text-muted text-xs mt-3 flex items-center gap-2">
          <span className="color-swatch-legend" />
          Los colores con un punto ya están en uso.
        </p>
      )}
      {isValueTaken && (
        <p role="status" className="text-[#f59e0b] text-xs mt-2">
          El color elegido ya está en uso.
        </p>
      )}
    </div>
  );
}
