import { describe, it, expect } from 'vitest';
import { BusinessRuleError, userMessage } from './errors';

describe('mensajes para el usuario', () => {
  it('muestra el motivo de una regla de negocio', () => {
    expect(userMessage(new BusinessRuleError('Las cuentas deben ser de la misma moneda'), 'Error al guardar'))
      .toBe('Las cuentas deben ser de la misma moneda');
  });

  it('reconoce el error aunque venga de otra copia del módulo (por nombre)', () => {
    const fromOtherModule = Object.assign(new Error('Cuenta no encontrada'), { name: 'BusinessRuleError' });
    expect(userMessage(fromOtherModule, 'Error al guardar')).toBe('Cuenta no encontrada');
  });

  it('los errores técnicos muestran el mensaje genérico', () => {
    expect(userMessage(new DOMException('QuotaExceeded', 'QuotaExceededError'), 'Error al guardar')).toBe('Error al guardar');
    expect(userMessage(undefined, 'Error al procesar')).toBe('Error al procesar');
  });
});
