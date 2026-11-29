// Formato de montos en guaraníes (es-PY, sin decimales).

// Número formateado para mostrar, p. ej. 1500000 -> "1.500.000".
export const fmt = (amount) => new Intl.NumberFormat('es-PY').format(amount || 0);

// Valor de un input de monto con separadores de miles; descarta todo lo que no sea dígito.
export const fmtInput = (value) => {
  if (!value) return '';
  const digits = String(value).replace(/\D/g, '');
  return digits ? parseInt(digits).toLocaleString('es-PY') : '';
};

// Convierte un texto con separadores a número entero; 0 si está vacío o no es válido.
export const parseAmount = (value) => (value && parseInt(String(value).replace(/\D/g, ''))) || 0;
