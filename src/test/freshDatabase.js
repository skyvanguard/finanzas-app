import { vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

// Devuelve el módulo de base de datos recién cargado sobre un IndexedDB vacío.
// Así cada test arranca sin conexión cacheada ni datos de otro test.
export const freshDatabase = async () => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  return import('../db/database.js');
};

// Respuesta de fetch para /backup-data.json.
export const backupResponse = (backup) => ({
  ok: true,
  json: async () => backup,
});
