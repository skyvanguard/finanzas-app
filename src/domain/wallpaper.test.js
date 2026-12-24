import { describe, it, expect } from 'vitest';
import { DEFAULT_BRIGHTNESS, surfaceBoost } from './wallpaper';

describe('opacidad extra de las superficies según el brillo del fondo', () => {
  it('con el brillo por defecto, o menos, no cambia nada', () => {
    expect(surfaceBoost(DEFAULT_BRIGHTNESS)).toBe(0);
    expect(surfaceBoost(30)).toBe(0);
    expect(surfaceBoost(10)).toBe(0);
  });

  it('con el brillo al máximo suma lo máximo', () => {
    expect(surfaceBoost(100)).toBe(0.1);
  });

  it('entre el valor por defecto y el máximo crece de forma pareja', () => {
    expect(surfaceBoost(75)).toBe(0.05);
    expect(surfaceBoost(60)).toBe(0.02);
    expect(surfaceBoost(90)).toBe(0.08);
  });

  it('un brillo fuera de rango no pasa del máximo', () => {
    expect(surfaceBoost(250)).toBe(0.1);
    expect(surfaceBoost(-40)).toBe(0);
  });

  it('sin un número válido se comporta como el brillo por defecto', () => {
    expect(surfaceBoost(undefined)).toBe(0);
    expect(surfaceBoost(NaN)).toBe(0);
    expect(surfaceBoost('80')).toBe(0);
  });
});
