// Fondo de pantalla: cómo influye su brillo en el resto de la interfaz.

export const DEFAULT_BRIGHTNESS = 50;
const MAX_BRIGHTNESS = 100;
// Opacidad extra de las superficies con el brillo al máximo.
const MAX_SURFACE_BOOST = 0.1;

/**
 * Cuánto más opacas tienen que ir las tarjetas y los campos según el brillo
 * del fondo. Hasta el brillo por defecto no cambia nada; de ahí en más crece
 * de forma pareja, porque un fondo muy brillante le quita contraste al texto.
 * @param {number} brightness brillo del fondo, de 10 a 100
 * @returns {number} opacidad que se suma, de 0 a 0.1
 */
export const surfaceBoost = (brightness) => {
  const value = Number.isFinite(brightness) ? brightness : DEFAULT_BRIGHTNESS;
  const excess = Math.min(Math.max(value - DEFAULT_BRIGHTNESS, 0), MAX_BRIGHTNESS - DEFAULT_BRIGHTNESS);
  const boost = (excess / (MAX_BRIGHTNESS - DEFAULT_BRIGHTNESS)) * MAX_SURFACE_BOOST;
  return Math.round(boost * 1000) / 1000;
};
