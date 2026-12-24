import { describe, it, expect, vi } from 'vitest';
import { ANSWER_DELAY_MS, DIALOG_KIND, createDialogStore, isReadyForAnswer } from './dialogs';

describe('diálogos de la app', () => {
  it('sin nada pendiente no hay diálogo para mostrar', () => {
    expect(createDialogStore().getCurrent()).toBeNull();
  });

  it('una confirmación se muestra con sus textos y espera la respuesta', async () => {
    const store = createDialogStore();
    const answer = store.confirm('¿Eliminar "Almuerzo"?', { confirmLabel: 'Eliminar', isDanger: true });

    const dialog = store.getCurrent();
    expect(dialog).toMatchObject({
      kind: DIALOG_KIND.CONFIRM,
      message: '¿Eliminar "Almuerzo"?',
      confirmLabel: 'Eliminar',
      cancelLabel: 'Cancelar',
      isDanger: true,
    });

    store.close(dialog.id, true);
    expect(await answer).toBe(true);
    expect(store.getCurrent()).toBeNull();
  });

  it('cancelar una confirmación responde que no', async () => {
    const store = createDialogStore();
    const answer = store.confirm('¿Seguir?');

    store.close(store.getCurrent().id, false);

    expect(await answer).toBe(false);
  });

  it('por defecto los botones están en español y no es una acción peligrosa', () => {
    const store = createDialogStore();
    store.confirm('¿Seguir?');
    expect(store.getCurrent()).toMatchObject({ confirmLabel: 'Aceptar', cancelLabel: 'Cancelar', isDanger: false });
  });

  it('un aviso tiene un solo botón y termina cuando se cierra, sin devolver nada', async () => {
    const store = createDialogStore();
    const done = store.alert('Datos importados correctamente');

    const dialog = store.getCurrent();
    expect(dialog).toMatchObject({ kind: DIALOG_KIND.ALERT, confirmLabel: 'Entendido' });
    expect(dialog.cancelLabel).toBeUndefined();

    store.close(dialog.id, true);
    expect(await done).toBeUndefined();
  });

  it('un aviso cerrado con Atrás también termina', async () => {
    const store = createDialogStore();
    const done = store.alert('Listo');

    store.close(store.getCurrent().id, false);

    expect(await done).toBeUndefined();
  });

  it('muestra un diálogo por vez, en el orden en que se pidieron', async () => {
    const store = createDialogStore();
    const first = store.confirm('Primero');
    const second = store.alert('Segundo');

    expect(store.getCurrent().message).toBe('Primero');
    store.close(store.getCurrent().id, true);
    expect(store.getCurrent().message).toBe('Segundo');
    store.close(store.getCurrent().id, true);

    expect(await first).toBe(true);
    await second;
    expect(store.getCurrent()).toBeNull();
  });

  it('cerrar un diálogo que ya no está no hace nada', async () => {
    const store = createDialogStore();
    const answer = store.confirm('¿Seguir?');
    const { id } = store.getCurrent();
    store.close(id, true);

    store.close(id, false);
    store.close(999, false);

    expect(await answer).toBe(true);
  });

  it('acepta como mensaje algo que no es texto, como un error', () => {
    const store = createDialogStore();
    store.alert(new Error('Falta el monto'));
    expect(store.getCurrent().message).toBe('Error: Falta el monto');
  });

  it('avisa a quien escucha cada vez que cambia el diálogo visible', () => {
    const store = createDialogStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    store.confirm('¿Seguir?');
    expect(listener).toHaveBeenCalledTimes(1);
    store.close(store.getCurrent().id, false);
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    store.alert('Otro');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('cada instancia tiene su propia cola', () => {
    const one = createDialogStore();
    const other = createDialogStore();
    one.alert('Solo acá');
    expect(other.getCurrent()).toBeNull();
  });

  it('dos confirmaciones encadenadas son dos diálogos distintos', async () => {
    const store = createDialogStore();
    const askTwice = async () => (await store.confirm('¿Eliminar todo?')) && store.confirm('Última advertencia');
    const answer = askTwice();
    const first = store.getCurrent();

    store.close(first.id, true);
    await Promise.resolve();
    await Promise.resolve();
    const second = store.getCurrent();

    expect(second.message).toBe('Última advertencia');
    expect(second.id).not.toBe(first.id);
    // La respuesta al primero, repetida (doble toque), no responde al segundo.
    store.close(first.id, true);
    expect(store.getCurrent()).toBe(second);
    store.close(second.id, false);
    expect(await answer).toBe(false);
  });

  it('getCurrent devuelve el mismo objeto mientras no cambie nada', () => {
    const store = createDialogStore();
    store.confirm('¿Seguir?');
    expect(store.getCurrent()).toBe(store.getCurrent());
  });
});

describe('un diálogo recién aparecido no atiende toques', () => {
  it('ignora el toque que llega enseguida (doble toque)', () => {
    expect(isReadyForAnswer(1000, 1000)).toBe(false);
    expect(isReadyForAnswer(1000, 1000 + ANSWER_DELAY_MS - 1)).toBe(false);
  });

  it('pasado el tiempo, lo atiende', () => {
    expect(isReadyForAnswer(1000, 1000 + ANSWER_DELAY_MS)).toBe(true);
    expect(isReadyForAnswer(1000, 5000)).toBe(true);
  });
});
