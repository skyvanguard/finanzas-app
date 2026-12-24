// Elección de color para cuentas, subdivisiones y categorías.
import { COLOR_FAMILIES, DEFAULT_COLOR, TONE_NAMES } from '../constants/colors';

// Columnas de la grilla: las familias se muestran en tandas de este tamaño.
export const FAMILIES_PER_BLOCK = 8;

const normalize = (color) => (typeof color === 'string' ? color.trim().toLowerCase() : '');

/**
 * @param {string} one
 * @param {string} other
 * @returns {boolean} true si son el mismo color, sin importar mayúsculas
 */
export const isSameColor = (one, other) => normalize(one) !== '' && normalize(one) === normalize(other);

const swatch = (family, toneIndex) => ({
  color: family.tones[toneIndex],
  label: `${family.name} ${TONE_NAMES[toneIndex]}`,
});

/**
 * La paleta en el orden en que se dibuja, fila por fila: cada tanda de
 * familias ocupa tres filas (claro, vivo y oscuro), así cada columna es una
 * familia y se recorre como un arcoíris.
 * @returns {{ color: string, label: string }[]}
 */
export const paletteGrid = () => {
  const blocks = [];
  for (let start = 0; start < COLOR_FAMILIES.length; start += FAMILIES_PER_BLOCK) {
    blocks.push(COLOR_FAMILIES.slice(start, start + FAMILIES_PER_BLOCK));
  }
  return blocks.flatMap((block) =>
    TONE_NAMES.flatMap((_, toneIndex) => block.map((family) => swatch(family, toneIndex))),
  );
};

// Orden para proponer colores: primero los vivos de cada familia (los más
// distintos entre sí), después los claros y al final los oscuros.
const SUGGESTION_TONE_ORDER = [1, 0, 2];
const suggestionOrder = () =>
  SUGGESTION_TONE_ORDER.flatMap((toneIndex) => COLOR_FAMILIES.map((family) => family.tones[toneIndex]));

/**
 * Color para un elemento nuevo: el primero de la paleta que todavía no usa
 * ningún otro. Con toda la paleta en uso, el color por defecto.
 * @param {(string | undefined | null)[]} usedColors colores de los demás elementos
 * @returns {string}
 */
export const suggestColor = (usedColors = []) =>
  suggestionOrder().find((color) => !usedColors.some((used) => isSameColor(used, color))) ?? DEFAULT_COLOR;

/**
 * Color que tenía el elemento al abrir el selector, si no es de la paleta
 * (viene de la paleta anterior o de un backup): se ofrece aparte, para poder
 * conservarlo o volver a él.
 * @param {string | undefined | null} initialColor
 * @returns {{ color: string, label: string } | null}
 */
export const extraSwatchFor = (initialColor) =>
  normalize(initialColor) !== '' && !isPaletteColor(initialColor) ? { color: initialColor, label: 'Color anterior' } : null;

/**
 * @param {string} color
 * @returns {boolean} true si el color es uno de los 48 de la paleta
 */
export const isPaletteColor = (color) =>
  COLOR_FAMILIES.some((family) => family.tones.some((tone) => isSameColor(tone, color)));

/**
 * @param {string} color
 * @param {(string | undefined | null)[]} usedColors colores de los demás elementos
 * @returns {boolean} true si otro elemento ya usa ese color
 */
export const isColorTaken = (color, usedColors = []) => usedColors.some((used) => isSameColor(used, color));

/**
 * Color de una categoría nueva cuando se le cambia el tipo en el formulario.
 * Si el color lo eligió el usuario, se respeta; si era el sugerido, se sugiere
 * otro que esté libre entre las categorías del tipo nuevo.
 * @param {{ color: string, hasPickedColor: boolean, usedColors: (string | undefined | null)[] }} input
 * @returns {string}
 */
export const colorAfterTypeChange = ({ color, hasPickedColor, usedColors }) =>
  hasPickedColor ? color : suggestColor(usedColors);

/**
 * Colores de una lista de elementos, sin el que se está editando.
 * @param {{ id: unknown, color?: string }[]} items
 * @param {unknown} [exceptId] id del elemento que se está editando
 * @returns {string[]}
 */
export const colorsInUse = (items = [], exceptId = null) =>
  items.filter((item) => item.id !== exceptId && normalize(item.color) !== '').map((item) => item.color);
