// Colores que vienen de los datos (cuentas, subdivisiones) y terminan en un
// estilo. Un backup armado a mano podría traer otra cosa, por ejemplo una
// `url(...)` que el navegador saldría a pedir al usarla como fondo.

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * @param {unknown} color
 * @param {string} fallback
 * @returns {string} `color` si es un hexadecimal #rrggbb; si no, `fallback`
 */
export const safeHexColor = (color, fallback) => (typeof color === 'string' && HEX_COLOR.test(color) ? color : fallback);
