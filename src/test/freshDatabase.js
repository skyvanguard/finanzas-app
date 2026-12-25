import { vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

// Devuelve el módulo de base de datos recién cargado sobre un IndexedDB vacío.
// Así cada test arranca sin conexión cacheada ni datos de otro test.
export const freshDatabase = async () => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  return import('../db/database.js');
};


// Lo mismo, con las funciones de los pagos del mes sobre esa misma base.
export const freshPaymentsDatabase = async () => {
  const database = await freshDatabase();
  const payments = await import('../db/monthlyPaymentsDb.js');
  return { ...database, ...payments };
};
