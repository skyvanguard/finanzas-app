import { describe, it, expect } from 'vitest';
import { tint, typeIconBackground, typeTextClass } from './typeStyles';

describe('colores por tipo de movimiento', () => {
  it('el texto de cada tipo usa el color del tema, no uno fijo', () => {
    expect(typeTextClass('income')).toBe('text-income');
    expect(typeTextClass('expense')).toBe('text-expense');
    expect(typeTextClass('transfer')).toBe('text-transfer');
  });

  it('un tipo desconocido va en blanco', () => {
    expect(typeTextClass('otro')).toBe('text-white');
    expect(typeTextClass(undefined)).toBe('text-white');
  });

  it('el fondo del ícono es el color del tema, casi transparente', () => {
    expect(typeIconBackground('income')).toBe('color-mix(in srgb, var(--color-income) 8%, transparent)');
    expect(typeIconBackground('expense')).toBe('color-mix(in srgb, var(--color-expense) 8%, transparent)');
    expect(typeIconBackground('transfer')).toBe('color-mix(in srgb, var(--color-transfer) 8%, transparent)');
  });

  it('un tipo desconocido lleva un fondo neutro', () => {
    expect(typeIconBackground('otro')).toBe('rgba(38, 38, 38, 0.08)');
  });

  it('tint mezcla cualquier color con transparente', () => {
    expect(tint('var(--color-primary)', 20)).toBe('color-mix(in srgb, var(--color-primary) 20%, transparent)');
  });
});
