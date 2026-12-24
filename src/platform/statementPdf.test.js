import { describe, it, expect, vi } from 'vitest';
import { PERIOD, SCOPE } from '../domain/statement';
import { createStatementDownloader, paginateBlocks } from './statementPdf';

describe('reparto de los bloques en páginas', () => {
  const PAGE = 1000;

  it('si todo entra, va en una sola página', () => {
    expect(paginateBlocks([150, 300, 200], PAGE)).toEqual([[0, 1, 2]]);
  });

  it('el bloque que no entra en lo que queda de la página pasa entero a la siguiente', () => {
    expect(paginateBlocks([400, 400, 400, 100], PAGE)).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('una página puede llenarse justo hasta el borde', () => {
    expect(paginateBlocks([500, 500, 1], PAGE)).toEqual([[0, 1], [2]]);
  });

  it('un bloque más alto que una página va solo en la suya', () => {
    expect(paginateBlocks([300, 1500, 200], PAGE)).toEqual([[0], [1], [2]]);
  });

  it('conserva el orden y no pierde ni repite bloques', () => {
    const heights = Array.from({ length: 200 }, (_, index) => 40 + ((index * 37) % 90));
    const pages = paginateBlocks(heights, PAGE);

    expect(pages.flat()).toEqual(heights.map((_, index) => index));
    pages.forEach((page) => {
      const used = page.reduce((total, index) => total + heights[index], 0);
      expect(used).toBeLessThanOrEqual(PAGE);
    });
  });

  it('sin bloques no hay páginas', () => {
    expect(paginateBlocks([], PAGE)).toEqual([]);
  });
});

describe('generar y guardar un extracto', () => {
  // Datos inventados.
  const accounts = [
    { id: 1, name: 'Billetera', type: 'cash', subaccounts: [] },
    { id: 2, name: 'Banco Ficticio', type: 'bank', subaccounts: [] },
  ];
  const categories = [{ id: 1, name: 'Supermercado', type: 'expense' }];
  const transactions = [
    { id: 1, type: 'income', amount: 1500000, description: 'Sueldo', accountId: 2, date: '2026-12-01' },
    { id: 2, type: 'expense', amount: 300000, description: 'Compra del mes', accountId: 1, categoryId: 1, date: '2026-12-05' },
    { id: 3, type: 'expense', amount: 90000, description: 'Fuera del mes', accountId: 1, date: '2026-11-20' },
  ];
  const request = {
    transactions,
    accounts,
    categories,
    period: PERIOD.MONTHLY,
    range: { start: '2026-12-01', end: '2026-12-31' },
    scope: { type: SCOPE.ALL },
  };
  const PDF_BASE64 = 'JVBERi0xLjMK';

  const fakes = ({ outcome = 'downloaded' } = {}) => ({
    renderPdf: vi.fn(async () => PDF_BASE64),
    saveFile: vi.fn(async () => outcome),
    getNow: () => new Date(2026, 11, 22, 9, 5),
  });

  it('sin movimientos no genera ni guarda nada', async () => {
    const platform = fakes();
    const download = createStatementDownloader(platform);

    const result = await download({ ...request, range: { start: '2025-01-01', end: '2025-01-31' } });

    expect(result).toEqual({ count: 0, outcome: null });
    expect(platform.renderPdf).not.toHaveBeenCalled();
    expect(platform.saveFile).not.toHaveBeenCalled();
  });

  it('dibuja el extracto del período y de la cuenta pedidos', async () => {
    const platform = fakes();
    const download = createStatementDownloader(platform);

    await download({ ...request, scope: { type: SCOPE.ACCOUNT, accountId: 1 } });

    const [html] = platform.renderPdf.mock.calls[0];
    expect(html).toContain('Mensual');
    expect(html).toContain('Martes, 1 de diciembre de 2026 — Jueves, 31 de diciembre de 2026');
    expect(html).toContain('<b style="color:#374151;">Cuenta:</b> Billetera');
    expect(html).toContain('22/12/2026 09:05');
    expect(html).toContain('Compra del mes');
    expect(html).not.toContain('Sueldo');
    expect(html).not.toContain('Fuera del mes');
  });

  it('guarda el PDF con el nombre de la cuenta y el rango, y avisa qué pasó', async () => {
    const platform = fakes();
    const download = createStatementDownloader(platform);

    const result = await download(request);

    expect(result).toEqual({ count: 2, outcome: 'downloaded' });
    expect(platform.saveFile).toHaveBeenCalledWith({
      fileName: 'extracto-todas-las-cuentas-2026-12-01_a_2026-12-31.pdf',
      base64: PDF_BASE64,
      mimeType: 'application/pdf',
      shareTitle: 'Guardar o enviar el extracto',
    });
  });

  it('si se cierra el menú de compartir lo informa junto con la cantidad', async () => {
    const download = createStatementDownloader(fakes({ outcome: 'cancelled' }));

    expect(await download(request)).toEqual({ count: 2, outcome: 'cancelled' });
  });

  it('mientras se genera un extracto no empieza otro', async () => {
    let finishRender;
    const renderPdf = vi.fn(() => new Promise((resolve) => { finishRender = () => resolve(PDF_BASE64); }));
    const platform = { ...fakes(), renderPdf };
    const download = createStatementDownloader(platform);

    const first = download(request);
    await expect(download(request)).rejects.toThrow('Ya se está generando un extracto');
    expect(renderPdf).toHaveBeenCalledTimes(1);

    finishRender();
    expect(await first).toEqual({ count: 2, outcome: 'downloaded' });
    expect(platform.saveFile).toHaveBeenCalledTimes(1);

    // Terminado el primero, se puede pedir otro.
    const second = download(request);
    finishRender();
    expect(await second).toEqual({ count: 2, outcome: 'downloaded' });
  });

  it('después de un fallo se puede volver a generar', async () => {
    const renderPdf = vi.fn().mockRejectedValueOnce(new Error('sin memoria')).mockResolvedValue(PDF_BASE64);
    const download = createStatementDownloader({ ...fakes(), renderPdf });

    await expect(download(request)).rejects.toThrow('sin memoria');
    expect(await download(request)).toEqual({ count: 2, outcome: 'downloaded' });
  });

  it('si falla el dibujo del PDF no guarda nada', async () => {
    const platform = { ...fakes(), renderPdf: vi.fn(async () => Promise.reject(new Error('sin memoria'))) };
    const download = createStatementDownloader(platform);

    await expect(download(request)).rejects.toThrow('sin memoria');
    expect(platform.saveFile).not.toHaveBeenCalled();
  });

  describe('avance y cancelación', () => {
    const abortError = () => new DOMException('Se canceló el extracto', 'AbortError');

    it('le pasa al dibujo el aviso de avance y la señal para cancelar', async () => {
      const platform = fakes();
      const download = createStatementDownloader(platform);
      const onProgress = vi.fn();
      const { signal } = new AbortController();

      await download({ ...request, onProgress, signal });

      expect(platform.renderPdf.mock.calls[0][1]).toEqual({ onProgress, signal });
    });

    it('si se cancela mientras se dibuja, lo informa y no guarda nada', async () => {
      const controller = new AbortController();
      const renderPdf = vi.fn(async () => {
        controller.abort();
        throw abortError();
      });
      const platform = { ...fakes(), renderPdf };
      const download = createStatementDownloader(platform);

      expect(await download({ ...request, signal: controller.signal })).toEqual({ count: 2, outcome: 'aborted' });
      expect(platform.saveFile).not.toHaveBeenCalled();
    });

    it('si se cancela justo al terminar el dibujo, tampoco guarda', async () => {
      const controller = new AbortController();
      const renderPdf = vi.fn(async () => {
        controller.abort();
        return PDF_BASE64;
      });
      const platform = { ...fakes(), renderPdf };
      const download = createStatementDownloader(platform);

      expect(await download({ ...request, signal: controller.signal })).toEqual({ count: 2, outcome: 'aborted' });
      expect(platform.saveFile).not.toHaveBeenCalled();
    });

    it('después de cancelar se puede generar otro extracto', async () => {
      const renderPdf = vi.fn().mockRejectedValueOnce(abortError()).mockResolvedValue(PDF_BASE64);
      const download = createStatementDownloader({ ...fakes(), renderPdf });

      expect((await download({ ...request, signal: AbortSignal.abort() })).outcome).toBe('aborted');
      expect(await download(request)).toEqual({ count: 2, outcome: 'downloaded' });
    });

    it('un "AbortError" que nadie pidió es un fallo, no una cancelación', async () => {
      const platform = { ...fakes(), renderPdf: vi.fn(async () => Promise.reject(abortError())) };
      const download = createStatementDownloader(platform);

      await expect(download(request)).rejects.toThrow('Se canceló el extracto');
      await expect(download({ ...request, signal: new AbortController().signal })).rejects.toThrow('Se canceló el extracto');
      expect(platform.saveFile).not.toHaveBeenCalled();
    });
  });
});
