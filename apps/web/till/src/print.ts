/**
 * Prints a receipt or kitchen ticket with the browser's own print window
 * (AirPrint on an iPad, the print service on Android). The page is swapped
 * for the paper only while printing: tablets print the whole page, never a
 * hidden frame.
 */
let queue: Promise<void> = Promise.resolve();

export function printPage(html: string): Promise<void> {
  const job = queue.then(() => printNow(html));
  queue = job.catch(() => undefined);
  return job;
}

async function printNow(html: string): Promise<void> {
  if (window.dineflowDevice) throw new Error('Choose the printer again in Till settings');
  if (typeof window.print !== 'function') throw new Error('This browser cannot print');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const css = doc.querySelector('style')?.textContent ?? '';
  const pageRule = /@page\s*\{[^}]*\}/.exec(css)?.[0] ?? '';

  document.getElementById('till-paper')?.remove();
  const paper = document.createElement('div');
  paper.id = 'till-paper';
  // A shadow root keeps the till's own styles off the receipt.
  const inside = paper.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css.replace(pageRule, '').replace(/\bbody\s*\{/, '.paper {');
  const body = document.createElement('div');
  body.className = 'paper';
  body.append(...doc.body.childNodes);
  inside.append(style, body);
  const page = document.createElement('style');
  page.textContent = `${pageRule} #till-paper { display: none } @media print { body > *:not(#till-paper) { display: none !important } #till-paper { display: block } body { background: #fff } }`;
  document.body.append(paper);
  document.head.append(page);
  try {
    const done = new Promise<void>((resolve) => window.addEventListener('afterprint', () => resolve(), { once: true }));
    window.print();
    // Some tablets never say they are done; the sale is saved already, so do not keep the cashier waiting.
    await Promise.race([done, new Promise((r) => setTimeout(r, 3_000))]);
  } finally {
    page.remove();
  }
}
