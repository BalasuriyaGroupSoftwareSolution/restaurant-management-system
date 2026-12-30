import type { PrintDoc } from './receipt.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (css: string, body: string) => `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
${css}
p { margin: 0; } .c { text-align: center; } .b { font-weight: bold; }
.r { display: flex; justify-content: space-between; gap: 8px; }
</style></head><body>${body}</body></html>`;
const FONTS = '"Segoe UI", "Iskoola Pota", "Nirmala UI", sans-serif';

function bodyOf(doc: PrintDoc): string {
  return doc.parts
    .map((p) => {
      switch (p.kind) {
        case 'title':
          return `<h1>${esc(p.text)}</h1>`;
        case 'center':
          return `<p class="c${p.bold ? ' b' : ''}">${esc(p.text)}</p>`;
        case 'text':
          return `<p>${esc(p.text)}</p>`;
        case 'row':
          return `<p class="r${p.bold ? ' b' : ''}"><span>${esc(p.left)}</span><span>${esc(p.right)}</span></p>`;
        case 'rule':
          return '<hr>';
        case 'feed':
          return '<br>';
      }
    })
    .join('\n');
}

/** The same document as a small HTML page, for printing on a Windows printer (any script, e.g. Sinhala). */
export function toHtml(doc: PrintDoc, widthMm: 58 | 80): string {
  return page(
    `@page { size: ${widthMm}mm auto; margin: 2mm; }
body { font: 12px/1.3 ${FONTS}; width: ${widthMm - 4}mm; margin: 0; }
h1 { font-size: 16px; text-align: center; margin: 0 0 2px; }
hr { border: 0; border-top: 1px dashed #000; margin: 3px 0; }`,
    bodyOf(doc),
  );
}

/** The same again, one pixel per printer dot, to be photographed and sent to a thermal printer as a picture. */
export function toDotsHtml(doc: PrintDoc, widthDots: number): string {
  return page(
    `html { background: #fff; overflow: hidden; }
body { font: 500 24px/1.35 ${FONTS}; width: ${widthDots}px; margin: 0; color: #000; }
h1 { font-size: 42px; line-height: 1.25; text-align: center; margin: 0 0 4px; }
hr { border: 0; border-top: 2px dashed #000; margin: 8px 0; }`,
    bodyOf(doc),
  );
}
