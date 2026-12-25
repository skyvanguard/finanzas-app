// Fechas y meses como texto corto para las vistas.
//
// Un registro con datos absurdos (por ejemplo, de un backup editado a mano)
// puede dar una fecha imposible: se muestra una raya en vez de dejar la vista
// sin dibujar.

import { format, isValid, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { isMonth } from '../domain/loanSchedule';

export const NO_DATE = '—';

const formatWith = (date, pattern) => (isValid(date) ? format(date, pattern, { locale: es }) : NO_DATE);
const firstDayOf = (month) => parseISO(`${month}-01`);

/**
 * @param {string} date 'YYYY-MM-DD'
 * @returns {string} "28 dic 2026"
 */
export const formatDueDate = (date) => formatWith(parseISO(String(date)), 'd MMM yyyy');

/**
 * @param {string} date 'YYYY-MM-DD'
 * @returns {string} "28 dic"
 */
export const formatDayMonth = (date) => formatWith(parseISO(String(date)), 'd MMM');

/**
 * @param {string} month 'YYYY-MM'
 * @returns {string} "dic 2026"
 */
export const formatMonth = (month) => (isMonth(month) ? formatWith(firstDayOf(month), 'MMM yyyy') : NO_DATE);

/**
 * @param {string} month 'YYYY-MM'
 * @returns {string} "Diciembre 2026"
 */
export const formatMonthLong = (month) => {
  if (!isMonth(month)) return NO_DATE;
  const text = formatWith(firstDayOf(month), 'MMMM yyyy');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
