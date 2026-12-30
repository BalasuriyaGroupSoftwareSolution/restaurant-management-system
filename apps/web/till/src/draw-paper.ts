import type { DrawPaper } from '../../../pos/src/main/printing/escpos';
import type { DocPart } from '../../../pos/src/main/printing/receipt';

/** Sizes in printer dots (8 to a millimetre). */
const TEXT = 24;
const TITLE = 42;
const GAP = 12;
const FONTS = '"Noto Sans Sinhala", "Noto Sans Tamil", Roboto, system-ui, sans-serif';

/** Draws a receipt or kitchen ticket with this tablet's own letters, for text the printer does not know. */
export const drawPaper: DrawPaper = async (doc, width) => {
  const measure = new OffscreenCanvas(8, 8).getContext('2d')!;
  type Line = { font: string; height: number; left?: string; right?: string; center?: string; rule?: boolean };
  const lines: Line[] = [];
  const font = (size: number, bold: boolean) => `${bold ? 700 : 500} ${size}px ${FONTS}`;
  const wrap = (text: string, f: string, room: number): string[] => {
    measure.font = f;
    const fits = (s: string) => measure.measureText(s).width <= room;
    const out: string[] = [];
    let line = '';
    // Leading spaces are an indent, so they stay.
    for (const word of text.match(/\s*\S+/g) ?? ['']) {
      if (!line || fits(line + word)) line += word;
      else {
        out.push(line);
        line = word.trimStart();
      }
      // One word wider than the paper: cut between letters, never inside a Sinhala or Tamil letter.
      while (!fits(line)) {
        const letters = [...new Intl.Segmenter().segment(line)].map((s) => s.segment);
        if (letters.length < 2) break;
        let n = letters.length - 1;
        while (n > 1 && !fits(letters.slice(0, n).join(''))) n--;
        out.push(letters.slice(0, n).join(''));
        line = letters.slice(n).join('');
      }
    }
    return [...out, line];
  };
  const add = (p: DocPart) => {
    switch (p.kind) {
      case 'title': {
        const f = font(TITLE, true);
        for (const center of wrap(p.text, f, width)) lines.push({ font: f, height: TITLE * 1.3, center });
        return;
      }
      case 'center': {
        const f = font(TEXT, !!p.bold);
        for (const center of wrap(p.text, f, width)) lines.push({ font: f, height: TEXT * 1.4, center });
        return;
      }
      case 'text': {
        const f = font(TEXT, false);
        for (const left of wrap(p.text, f, width)) lines.push({ font: f, height: TEXT * 1.4, left });
        return;
      }
      case 'row': {
        const f = font(TEXT, !!p.bold);
        measure.font = f;
        const amount = p.right ? measure.measureText(p.right).width + GAP : 0;
        wrap(p.left, f, width - amount).forEach((left, i) => lines.push({ font: f, height: TEXT * 1.4, left, right: i === 0 ? p.right : '' }));
        return;
      }
      case 'rule':
        lines.push({ font: '', height: 18, rule: true });
        return;
      case 'feed':
        lines.push({ font: '', height: TEXT });
    }
  };
  doc.parts.forEach(add);

  const height = Math.ceil(lines.reduce((h, l) => h + l.height, 0));
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, width, height);
  g.fillStyle = '#000';
  g.textBaseline = 'middle';
  let y = 0;
  for (const l of lines) {
    const middle = y + l.height / 2;
    y += l.height;
    if (l.rule) for (let x = 0; x < width; x += 14) g.fillRect(x, middle, 8, 2);
    g.font = l.font;
    if (l.center) g.fillText(l.center, (width - g.measureText(l.center).width) / 2, middle);
    if (l.left) g.fillText(l.left, 0, middle);
    if (l.right) g.fillText(l.right, width - g.measureText(l.right).width, middle);
  }
  const pixels = g.getImageData(0, 0, width, height).data;
  const dark = new Uint8Array(width * height);
  for (let i = 0; i < dark.length; i++) dark[i] = pixels[i * 4]! < 150 ? 1 : 0;
  return Promise.resolve({ width, height, dark });
};
