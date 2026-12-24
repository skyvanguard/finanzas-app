// Con estos tipos de `InputEvent` el navegador avisa que el texto entró pegado
// o arrastrado, no tecleado.
const PASTE_INPUT_TYPES = ['insertFromPaste', 'insertFromDrop'];

/**
 * @param {{ nativeEvent?: { inputType?: string } }} event evento `onChange` de un input
 * @returns {boolean} true si el cambio fue pegar (o soltar) un texto
 */
export const isPasteEvent = (event) => PASTE_INPUT_TYPES.includes(event?.nativeEvent?.inputType);
