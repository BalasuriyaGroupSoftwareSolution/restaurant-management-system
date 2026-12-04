import type { PrintDoc } from './receipt.js';

const ESC = 0x1b;
const GS = 0x1d;

/**
 * Turns a document into ESC/POS bytes for 80 mm (48 columns) or 58 mm
 * (32 columns) thermal printers.
 *
 * Text mode prints Latin letters only. Anything else (for example Sinhala or
 * Tamil menu names) is printed as "?". Use a Windows printer (SYSTEM) for
 * those until image printing is added.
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
  push(ESC, 0x64, 4); // feed 4 lines
  push(GS, 0x56, 0x42, 0x00); // partial cut
  if (doc.openDrawer) push(ESC, 0x70, 0x00, 0x19, 0xfa); // pulse drawer pin 2
  return Buffer.from(out);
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
