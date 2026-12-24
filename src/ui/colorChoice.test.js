import { describe, it, expect } from 'vitest';
import { COLORS, COLOR_FAMILIES, DEFAULT_ACCOUNT_COLOR, DEFAULT_COLOR, TONE_NAMES } from '../constants/colors';
import {
  FAMILIES_PER_BLOCK,
  colorAfterTypeChange,
  colorsInUse,
  extraSwatchFor,
  isColorTaken,
  isPaletteColor,
  isSameColor,
  paletteGrid,
  suggestColor,
} from './colorChoice';

describe('paleta de colores', () => {
  it('tiene 48 colores, tres tonos por familia', () => {
    expect(COLORS).toHaveLength(48);
    COLOR_FAMILIES.forEach((family) => expect(family.tones).toHaveLength(TONE_NAMES.length));
  });

  it('todos son colores #rrggbb válidos y ninguno se repite', () => {
    COLORS.forEach((color) => expect(color).toMatch(/^#[0-9a-f]{6}$/));
    expect(new Set(COLORS).size).toBe(COLORS.length);
  });

  it('conserva los colores que la app ya ofrecía y que se distinguen entre sí', () => {
    // De los 15 anteriores solo quedan fuera dos que eran casi iguales a otro:
    // #ff6b6b (≈ rojo) y #10b981 (≈ menta). Quien ya los usa los conserva.
    const kept = ['#00d09c', '#8b5cf6', '#3b82f6', '#f59e0b', '#ec4899', '#06b6d4', '#84cc16', '#14b8a6', '#f97316', '#ef4444', '#a855f7', '#6366f1', '#eab308'];
    kept.forEach((color) => expect(COLORS).toContain(color));
  });

  it('los colores por defecto son de la paleta', () => {
    expect(COLORS).toContain(DEFAULT_COLOR);
    expect(COLORS).toContain(DEFAULT_ACCOUNT_COLOR);
  });
});

describe('grilla del selector', () => {
  const grid = paletteGrid();

  it('muestra todos los colores, una sola vez cada uno', () => {
    expect(grid.map((swatch) => swatch.color).sort()).toEqual([...COLORS].sort());
  });

  it('cada columna es una familia: debajo del claro va el vivo y después el oscuro', () => {
    const [light, vivid, deep] = COLOR_FAMILIES[0].tones;
    expect(grid[0].color).toBe(light);
    expect(grid[FAMILIES_PER_BLOCK].color).toBe(vivid);
    expect(grid[FAMILIES_PER_BLOCK * 2].color).toBe(deep);
  });

  it('la primera fila recorre las familias en orden', () => {
    expect(grid.slice(0, FAMILIES_PER_BLOCK).map((swatch) => swatch.label)).toEqual([
      'Rojo claro', 'Naranja claro', 'Ámbar claro', 'Amarillo claro', 'Lima claro', 'Verde claro', 'Menta claro', 'Turquesa claro',
    ]);
  });

  it('cada color tiene un nombre distinto, para leerlo en voz alta', () => {
    expect(new Set(grid.map((swatch) => swatch.label)).size).toBe(grid.length);
  });
});

describe('proponer un color libre', () => {
  it('sin nada en uso propone el primer color vivo', () => {
    expect(suggestColor([])).toBe(COLOR_FAMILIES[0].tones[1]);
  });

  it('saltea los que ya usa otro elemento, sin importar mayúsculas', () => {
    expect(suggestColor(['#EF4444', '#f97316'])).toBe(COLOR_FAMILIES[2].tones[1]);
  });

  it('agotados los vivos sigue con los claros y después con los oscuros', () => {
    const vivid = COLOR_FAMILIES.map((family) => family.tones[1]);
    const light = COLOR_FAMILIES.map((family) => family.tones[0]);
    expect(suggestColor(vivid)).toBe(light[0]);
    expect(suggestColor([...vivid, ...light])).toBe(COLOR_FAMILIES[0].tones[2]);
  });

  it('con 47 colores en uso propone el que queda', () => {
    const last = COLORS[20];
    expect(suggestColor(COLORS.filter((color) => color !== last))).toBe(last);
  });

  it('con toda la paleta en uso vuelve al color por defecto', () => {
    expect(suggestColor(COLORS)).toBe(DEFAULT_COLOR);
  });

  it('ignora colores vacíos o que no son de la paleta', () => {
    expect(suggestColor([undefined, null, '', '#123456'])).toBe(COLOR_FAMILIES[0].tones[1]);
  });
});

describe('colores en uso', () => {
  const items = [
    { id: 1, color: '#ef4444' },
    { id: 2, color: '#3b82f6' },
    { id: 3 },
    { id: 4, color: '' },
  ];

  it('devuelve los colores de los elementos que tienen uno', () => {
    expect(colorsInUse(items)).toEqual(['#ef4444', '#3b82f6']);
  });

  it('no cuenta el elemento que se está editando', () => {
    expect(colorsInUse(items, 1)).toEqual(['#3b82f6']);
  });

  it('sin lista no hay colores en uso', () => {
    expect(colorsInUse()).toEqual([]);
  });
});

describe('comparar colores', () => {
  it('no distingue mayúsculas ni espacios alrededor', () => {
    expect(isSameColor('#EF4444', ' #ef4444 ')).toBe(true);
  });

  it('un color vacío no es igual a nada, ni a otro vacío', () => {
    expect(isSameColor('', '')).toBe(false);
    expect(isSameColor(undefined, undefined)).toBe(false);
    expect(isSameColor('#ef4444', null)).toBe(false);
  });
});

describe('color que ya no está en la paleta', () => {
  it('un color de la paleta anterior se ofrece aparte como "Color anterior"', () => {
    expect(extraSwatchFor('#ff6b6b')).toEqual({ color: '#ff6b6b', label: 'Color anterior' });
    expect(extraSwatchFor('#10b981')).toEqual({ color: '#10b981', label: 'Color anterior' });
  });

  it('un color de la paleta no se ofrece dos veces, tampoco en mayúsculas', () => {
    expect(extraSwatchFor('#ef4444')).toBeNull();
    expect(extraSwatchFor('#EF4444')).toBeNull();
  });

  it('sin color no hay nada que ofrecer', () => {
    expect(extraSwatchFor('')).toBeNull();
    expect(extraSwatchFor(undefined)).toBeNull();
    expect(extraSwatchFor(null)).toBeNull();
  });

  it('isPaletteColor distingue los colores propios de los ajenos', () => {
    expect(isPaletteColor('#00D09C')).toBe(true);
    expect(isPaletteColor('#123456')).toBe(false);
    expect(isPaletteColor(undefined)).toBe(false);
  });
});

describe('color ya usado por otro elemento', () => {
  it('lo detecta sin importar mayúsculas', () => {
    expect(isColorTaken('#ef4444', ['#EF4444'])).toBe(true);
    expect(isColorTaken('#ef4444', ['#3b82f6'])).toBe(false);
  });

  it('sin colores en uso, o sin color, nunca está usado', () => {
    expect(isColorTaken('#ef4444')).toBe(false);
    expect(isColorTaken('', [''])).toBe(false);
    expect(isColorTaken(undefined, [undefined])).toBe(false);
  });
});

describe('cambiar el tipo de una categoría nueva', () => {
  const usedInNewType = ['#ef4444', '#f97316'];

  it('si el color era el sugerido, sugiere uno libre entre las del tipo nuevo', () => {
    expect(colorAfterTypeChange({ color: '#ef4444', hasPickedColor: false, usedColors: usedInNewType })).toBe('#f59e0b');
  });

  it('si el color lo eligió el usuario, lo respeta aunque esté repetido', () => {
    expect(colorAfterTypeChange({ color: '#ef4444', hasPickedColor: true, usedColors: usedInNewType })).toBe('#ef4444');
  });
});
