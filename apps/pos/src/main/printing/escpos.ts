import type { PrintDoc } from './receipt.js';

const ESC = 0x1b;
const GS = 0x1d;

/**
 * Turns a document into ESC/POS bytes for 80 mm (48 columns) or 58 mm
 * (32 columns) thermal printers.
 *
 * Text mode prints Latin letters only. Anything else (for example Sinhala or
 * Tamil menu names) comes out as "?", so those are sent as a picture instead
 * (needsPicture, pictureToEscPos).
 */
export function toEscPos(doc: PrintDoc, columns = 48): Buffer {
  const out: number[] = [];
  const push = (...b: number[]) => out.push(...b);
  const text = (s: string) => {
    for (const ch of s) {
      const c = ch.codePointAt(0)!;
      push(c >= 0x20 && c < 0x7f ? c : 0x3f);
    }
  };
  const align = (n: 0 | 1 | 2) => push(ESC, 0x61, n);
  const bold = (on: boolean) => push(ESC, 0x45, on ? 1 : 0);
  const size = (double: boolean) => push(GS, 0x21, double ? 0x11 : 0x00);
  const nl = () => push(0x0a);

  push(ESC, 0x40); // initialise
  for (const part of doc.parts) {
    switch (part.kind) {
      case 'title':
        align(1);
        bold(true);
        size(true);
        for (const line of wrap(part.text, Math.floor(columns / 2))) {
          text(line);
          nl();
        }
        size(false);
        bold(false);
        break;
      case 'center':
        align(1);
        bold(!!part.bold);
        for (const line of wrap(part.text, columns)) {
          text(line);
          nl();
        }
        bold(false);
        break;
      case 'text':
        align(0);
        for (const line of wrap(part.text, columns)) {
          text(line);
          nl();
        }
        break;
      case 'row': {
        align(0);
        bold(!!part.bold);
        text(row(part.left, part.right, columns));
        nl();
        bold(false);
        break;
      }
      case 'rule':
        align(0);
        text('-'.repeat(columns));
        nl();
        break;
      case 'feed':
        nl();
        break;
    }
  }
  push(...ending(doc.openDrawer));
  return Buffer.from(out);
}

/** Feed, cut, and pulse the drawer (pin 2) if asked. */
const ending = (openDrawer: boolean) => [ESC, 0x64, 4, GS, 0x56, 0x42, 0x00, ...(openDrawer ? [ESC, 0x70, 0x00, 0x19, 0xfa] : [])];

/** A drawn page: one byte per printer dot, row by row; anything but 0 is black. */
export interface PaperPicture {
  width: number;
  height: number;
  dark: Uint8Array;
}
/** Draws a document this many dots wide, for text the printer has no letters for. */
export type DrawPaper = (doc: PrintDoc, widthDots: number) => Promise<PaperPicture>;

/** Printable dots across the paper: 80 mm and 58 mm printers at 203 dpi. */
export const dotsAcross = (columns: number) => (columns === 32 ? 384 : 576);

/** True when a document has letters that text mode cannot print. */
export function needsPicture(doc: PrintDoc): boolean {
  const odd = (s: string) => /[^\x20-\x7e\s]/.test(s);
  return doc.parts.some((p) => ('text' in p ? odd(p.text) : p.kind === 'row' && (odd(p.left) || odd(p.right))));
}

/** Small printers hold little at a time, so the picture goes in strips. */
const STRIP_ROWS = 128;

export function pictureToEscPos(picture: PaperPicture, openDrawer: boolean): Buffer {
  const across = Math.ceil(picture.width / 8);
  const chunks: Buffer[] = [Buffer.from([ESC, 0x40, ESC, 0x61, 0x00])];
  for (let top = 0; top < picture.height; top += STRIP_ROWS) {
    const rows = Math.min(STRIP_ROWS, picture.height - top);
    const bits = Buffer.alloc(across * rows);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < picture.width; x++) {
        if (picture.dark[(top + y) * picture.width + x]) bits[y * across + (x >> 3)]! |= 0x80 >> (x & 7);
      }
    }
    chunks.push(Buffer.from([GS, 0x76, 0x30, 0x00, across & 0xff, across >> 8, rows & 0xff, rows >> 8]), bits);
  }
  chunks.push(Buffer.from(ending(openDrawer)));
  return Buffer.concat(chunks);
}

/** Only the drawer pulse (for "No sale"). */
export function drawerKick(): Buffer {
  return Buffer.from([ESC, 0x40, ESC, 0x70, 0x00, 0x19, 0xfa]);
}

/** Left text and right text on one line; the left is cut short if they do not fit. */
export function row(left: string, right: string, columns: number): string {
  const space = columns - right.length - 1;
  const l = left.length > space ? left.slice(0, Math.max(0, space)) : left;
  return l + ' '.repeat(Math.max(1, columns - l.length - right.length)) + right;
}

export function wrap(s: string, columns: number): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (!line) line = w;
    else if (line.length + 1 + w.length <= columns) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
    while (line.length > columns) {
      lines.push(line.slice(0, columns));
      line = line.slice(columns);
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
