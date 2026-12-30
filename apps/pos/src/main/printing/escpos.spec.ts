import { describe, expect, it } from 'vitest';
import { needsPicture, pictureToEscPos, toEscPos, type PaperPicture } from './escpos.js';
import { EscPosPrinter, validPrinterConfig } from './printers.js';
import type { PrintDoc } from './receipt.js';

const doc = (text: string, openDrawer = false): PrintDoc => ({ parts: [{ kind: 'title', text }, { kind: 'rule' }, { kind: 'row', left: '1 x Tea', right: '350.00' }], openDrawer });

/** Reads GS v 0 strips back into rows of dots. */
function dots(bytes: Buffer): string[] {
  const rows: string[] = [];
  for (let i = bytes.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0])); i >= 0; ) {
    const across = bytes.readUInt16LE(i + 4);
    const count = bytes.readUInt16LE(i + 6);
    for (let y = 0; y < count; y++) rows.push([...bytes.subarray(i + 8 + y * across, i + 8 + (y + 1) * across)].map((b) => b.toString(2).padStart(8, '0')).join(''));
    const next = i + 8 + across * count;
    i = bytes[next] === 0x1d && bytes[next + 1] === 0x76 ? next : -1;
  }
  return rows;
}

describe('Printing letters the printer does not have', () => {
  it('knows which documents need a picture', () => {
    expect(needsPicture(doc('Fried rice'))).toBe(false);
    expect(needsPicture(doc('බත්'))).toBe(true);
    expect(needsPicture(doc('சோறு'))).toBe(true);
    expect(needsPicture({ parts: [{ kind: 'row', left: '1 x තේ', right: '' }], openDrawer: false })).toBe(true);
  });

  it('sends every dot, in strips, then cuts and opens the drawer', () => {
    const width = 20;
    const height = 300;
    const dark = new Uint8Array(width * height).map((_, i) => (i % 7 === 0 ? 1 : 0));
    const bytes = pictureToEscPos({ width, height, dark }, true);
    const rows = dots(bytes);
    expect(rows).toHaveLength(height);
    rows.forEach((r, y) => expect(r).toBe(Array.from(dark.subarray(y * width, (y + 1) * width)).join('').padEnd(24, '0')));
    expect(bytes.subarray(-5).toString('hex')).toBe('1b700019fa');
    expect(pictureToEscPos({ width, height, dark }, false).includes(Buffer.from('1b7000', 'hex'))).toBe(false);
  });

  it('draws only when it must, as wide as the paper', async () => {
    const sent: Buffer[] = [];
    const widths: number[] = [];
    const draw = (_: PrintDoc, width: number): Promise<PaperPicture> => {
      widths.push(width);
      return Promise.resolve({ width, height: 1, dark: new Uint8Array(width) });
    };
    const send = (b: Buffer) => Promise.resolve(void sent.push(b));
    await new EscPosPrinter(48, send, draw).print(doc('Tea'));
    await new EscPosPrinter(48, send, draw).print(doc('තේ'));
    await new EscPosPrinter(32, send, draw).print(doc('தேநீர்'));
    expect(sent[0]).toEqual(toEscPos(doc('Tea'), 48));
    expect(widths).toEqual([576, 384]);
  });

  it('accepts a printer of this device only by a proper id', () => {
    expect(validPrinterConfig({ type: 'DEVICE', id: 'bt:00:11:22:AA:BB:CC', name: ' Rongta ', columns: 32 })).toEqual({ type: 'DEVICE', id: 'bt:00:11:22:AA:BB:CC', name: 'Rongta', columns: 32 });
    expect(() => validPrinterConfig({ type: 'DEVICE', id: '../x' })).toThrow();
  });
});
