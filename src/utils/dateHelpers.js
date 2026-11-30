// Utilidades de fecha basadas en la hora local del dispositivo.

// Fecha local en formato YYYY-MM-DD.
export const getLocalDate = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

// Fecha y hora local en formato ISO con offset, p. ej. 2026-11-28T14:05:09-03:00.
export const getLocalDateTime = () => {
  const now = new Date();
  const offsetMinutes = -now.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const offsetHours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, '0');
  const offsetMins = String(Math.abs(offsetMinutes) % 60).padStart(2, '0');
  return (
    now.getFullYear() +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0') +
    'T' +
    String(now.getHours()).padStart(2, '0') +
    ':' +
    String(now.getMinutes()).padStart(2, '0') +
    ':' +
    String(now.getSeconds()).padStart(2, '0') +
    sign +
    offsetHours +
    ':' +
    offsetMins
  );
};

// Días que faltan hasta el día `dueDay` (del mes actual o, si ya pasó, del siguiente).
// Un vencimiento el 29, 30 o 31 cae el último día en los meses más cortos.
export const getDaysUntil = (dueDay) => {
  const today = new Date();
  const day = Number(dueDay) || 0;
  const currentDay = today.getDate();
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const daysInNextMonth = new Date(today.getFullYear(), today.getMonth() + 2, 0).getDate();
  const dueThisMonth = Math.min(day, daysInMonth);
  if (dueThisMonth >= currentDay) return dueThisMonth - currentDay;
  return daysInMonth - currentDay + Math.min(day, daysInNextMonth);
};

// Nombre del mes actual en español (p. ej. "noviembre").
export const getCurrentMonthName = () => new Date().toLocaleDateString('es-ES', { month: 'long' });

// Formatea una fecha en español. Las fechas YYYY-MM-DD se fijan al mediodía
// para que la zona horaria no las corra al día anterior.
export const formatDate = (date, format = 'short') => {
  const normalizedDate = typeof date === 'string' && date.length === 10 ? date + 'T12:00:00' : date;
  const parsedDate = new Date(normalizedDate);
  const options =
    format === 'short'
      ? { day: 'numeric', month: 'short' }
      : { day: 'numeric', month: 'long', year: 'numeric' };
  return parsedDate.toLocaleDateString('es-ES', options);
};
