import { describe, it, expect } from 'vitest';
import { COLORS } from '../constants/colors';
import { parseBackup } from './backup';

describe('colores de un backup', () => {
  const hostile = 'url(https://example.com/x.png)';

  it('los colores hexadecimales quedan como están', () => {
    const backup = parseBackup({
      accounts: [{ id: 1, color: '#00d09c', subaccounts: [{ id: 1, color: '#06B6D4' }] }],
      categories: [{ id: 1, color: '#ef4444' }],
      settings: [{ key: 'theme', value: { primary: '#123456', income: '#abcdef' } }],
    });

    expect(backup.accounts[0].color).toBe('#00d09c');
    expect(backup.accounts[0].subaccounts[0].color).toBe('#06B6D4');
    expect(backup.categories[0].color).toBe('#ef4444');
    expect(backup.settings[0].value).toEqual({ primary: '#123456', income: '#abcdef' });
  });

  it('todos los colores de la paleta de la app pasan sin cambios', () => {
    const backup = parseBackup({
      accounts: [{ id: 1, color: COLORS[0], subaccounts: COLORS.map((color, index) => ({ id: index + 1, color })) }],
      categories: COLORS.map((color, index) => ({ id: index + 1, color })),
    });

    expect(backup.accounts[0].subaccounts.map((sub) => sub.color)).toEqual(COLORS);
    expect(backup.categories.map((category) => category.color)).toEqual(COLORS);
  });

  it('un color que no es #rrggbb (podría ser una url) se reemplaza por uno seguro', () => {
    const backup = parseBackup({
      accounts: [{ id: 1, color: hostile, subaccounts: [{ id: 1, name: 'Sub', color: 'red;background:url(x)' }] }],
      categories: [{ id: 1, color: 42 }],
      settings: [{ key: 'theme', value: { primary: hostile, income: '#00d09c' } }],
    });
    const isHex = (color) => /^#[0-9a-f]{6}$/i.test(color);

    expect(isHex(backup.accounts[0].color)).toBe(true);
    expect(isHex(backup.accounts[0].subaccounts[0].color)).toBe(true);
    expect(backup.accounts[0].subaccounts[0].name).toBe('Sub');
    expect(isHex(backup.categories[0].color)).toBe(true);
    expect(isHex(backup.settings[0].value.primary)).toBe(true);
    expect(backup.settings[0].value.income).toBe('#00d09c');
  });

  it('el fondo de pantalla solo puede ser una imagen incrustada, nunca una dirección remota', () => {
    const wallpaperOf = (value) => parseBackup({ accounts: [], settings: [{ key: 'wallpaper', value }] }).settings[0].value;

    expect(wallpaperOf({ image: 'data:image/jpeg;base64,AAA', brightness: 80 })).toEqual({ image: 'data:image/jpeg;base64,AAA', brightness: 80 });
    expect(wallpaperOf({ image: null, brightness: 50 })).toEqual({ image: null, brightness: 50 });
    expect(wallpaperOf({ image: 'https://example.com/x.png', brightness: 50 }).image).toBeNull();
    expect(wallpaperOf({ image: 'data:text/html,<script>', brightness: 50 }).image).toBeNull();
    // El brillo termina dentro de un estilo: tiene que ser un número entre 10 y 100.
    expect(wallpaperOf({ image: null, brightness: '50%);background:url(x' }).brightness).toBe(50);
    expect(wallpaperOf({ image: null, brightness: 500 }).brightness).toBe(100);
    expect(wallpaperOf({ image: null, brightness: 0 }).brightness).toBe(10);
  });

  it('no agrega color a los registros que no lo traen ni toca otros ajustes', () => {
    const wallpaper = { key: 'wallpaper', value: { image: 'data:image/png;base64,AAA', brightness: 80 } };
    const backup = parseBackup({ accounts: [{ id: 1, name: 'Sin color' }], settings: [wallpaper] });

    expect(backup.accounts[0]).toEqual({ id: 1, name: 'Sin color' });
    expect(backup.settings[0]).toEqual(wallpaper);
  });
});
