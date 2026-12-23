import { describe, it, expect } from 'vitest';
import { safeHexColor } from './safeColor';

const FALLBACK = '#8b5cf6';

describe('color seguro para estilos', () => {
  it('deja pasar un color #rrggbb', () => {
    expect(safeHexColor('#00d09c', FALLBACK)).toBe('#00d09c');
    expect(safeHexColor('#3B82F6', FALLBACK)).toBe('#3B82F6');
  });

  it('cambia por el de respaldo cualquier otra cosa', () => {
    // Un backup armado a mano podría traer una url() para que el navegador la pida.
    expect(safeHexColor('url(//ejemplo.invalid/a) /*', FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor('#00d09c; background:url(x)', FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor('red', FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor('#fff', FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor('#12345g', FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor(undefined, FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor(null, FALLBACK)).toBe(FALLBACK);
    expect(safeHexColor(123456, FALLBACK)).toBe(FALLBACK);
  });
});
