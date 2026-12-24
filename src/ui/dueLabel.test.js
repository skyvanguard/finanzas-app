import { describe, it, expect } from 'vitest';
import { dueLabel } from './dueLabel';

describe('texto del vencimiento', () => {
  it('dice cuántos días faltan', () => {
    expect(dueLabel(4)).toBe('4d');
    expect(dueLabel(35)).toBe('35d');
  });

  it('el día del vencimiento dice "Hoy", o el texto que se le pida', () => {
    expect(dueLabel(0)).toBe('Hoy');
    expect(dueLabel(0, '¡Hoy!')).toBe('¡Hoy!');
  });

  it('una cuota vencida dice cuántos días lleva atrasada', () => {
    expect(dueLabel(-1)).toBe('Atrasada 1d');
    expect(dueLabel(-26)).toBe('Atrasada 26d');
  });
});
