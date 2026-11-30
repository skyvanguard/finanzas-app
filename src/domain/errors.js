// Errores de reglas de negocio: su mensaje está pensado para mostrarse tal cual
// al usuario ("Las cuentas deben ser de la misma moneda"). Cualquier otro error
// (IndexedDB, red, bugs) se muestra con un mensaje genérico.

export class BusinessRuleError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BusinessRuleError';
  }
}

// Se compara por nombre y no con instanceof, para reconocerlo aunque el
// módulo se haya cargado dos veces (tests, recarga en caliente).
const isBusinessRuleError = (error) => error?.name === 'BusinessRuleError' && typeof error.message === 'string';

/** Texto para mostrar al usuario: el motivo si es una regla, si no `fallback`. */
export const userMessage = (error, fallback) => (isBusinessRuleError(error) ? error.message : fallback);
