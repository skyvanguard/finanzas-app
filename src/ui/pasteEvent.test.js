import { describe, it, expect } from 'vitest';
import { isPasteEvent } from './pasteEvent';

describe('reconocer un pegado por el evento del input', () => {
  it('pegar y soltar un texto arrastrado cuentan como pegado', () => {
    expect(isPasteEvent({ nativeEvent: { inputType: 'insertFromPaste' } })).toBe(true);
    expect(isPasteEvent({ nativeEvent: { inputType: 'insertFromDrop' } })).toBe(true);
  });

  it('teclear y borrar no', () => {
    expect(isPasteEvent({ nativeEvent: { inputType: 'insertText' } })).toBe(false);
    expect(isPasteEvent({ nativeEvent: { inputType: 'deleteContentBackward' } })).toBe(false);
  });

  it('un evento sin ese dato no es un pegado', () => {
    expect(isPasteEvent({ nativeEvent: {} })).toBe(false);
    expect(isPasteEvent({})).toBe(false);
    expect(isPasteEvent(undefined)).toBe(false);
  });
});
