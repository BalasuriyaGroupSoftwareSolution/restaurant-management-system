/**
 * The customer display a phone or tablet opens from the hub till over the
 * shop Wi-Fi: http://<till address>:<port>/customer. No internet, no build
 * step; all text goes in with textContent. Looks like CustomerScreen.tsx.
 */
export const CUSTOMER_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DineFlow customer display</title>
<link rel="stylesheet" href="/customer.css">
</head>
<body>
<section id="pair" hidden>
  <h1>Connect this screen</h1>
  <p>On the till, open Till settings, turn on Screens on Wi-Fi, and press Show code.</p>
  <label>Code <input id="code" inputmode="numeric" maxlength="6" autocomplete="off"></label>
  <button id="go" type="button">Connect</button>
  <p id="pairmsg" role="alert"></p>
</section>
<main id="show"></main>
<p id="state" role="status"></p>
<script src="/customer.js"></script>
</body>
</html>`;

export const CUSTOMER_CSS = `*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;font-family:Inter,system-ui,sans-serif;background:#1c1f24;color:#fff}
#pair{max-width:420px;margin:48px auto;background:#fff;color:#111827;padding:24px;border-radius:16px}#pair label{display:flex;flex-direction:column;gap:4px;margin:12px 0;font-weight:600}
#pair input{font:inherit;font-size:24px;padding:8px;border:1px solid #d1d5db;border-radius:8px}#pair button{width:100%;padding:12px;font:inherit;font-weight:700;border:0;border-radius:10px;background:#c8913a;color:#1c1f24}
#pairmsg{color:#b91c1c}#show{height:100%}[hidden]{display:none!important}
#state{position:fixed;left:0;right:0;bottom:0;margin:0;padding:12px;text-align:center;font-size:14px;color:#e5e7eb;background:rgba(0,0,0,.6)}#state:empty{display:none}
.idle{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3vmin;padding:5vmin;text-align:center}
.idle p{margin:0;font-size:4vmin;color:#9ca3af}.idle h1{margin:0;font-size:9vmin;line-height:1.1}.idle .branch{color:#c8913a}
.bill{height:100%;display:flex}.items{flex:1;min-width:0;display:flex;flex-direction:column;background:#f6f5f2;color:#1c1f24}
.items header{display:flex;justify-content:space-between;gap:16px;align-items:baseline;padding:2.5vmin 4vmin;background:#fff;border-bottom:1px solid #e5e7eb}
.items h1{margin:0;font-size:4.5vmin}.items header span{font-size:3vmin;color:#6b7280;white-space:nowrap}
.items ul{list-style:none;margin:0;padding:0 4vmin;flex:1;min-height:0;overflow:hidden}
.items li{display:flex;gap:2.5vmin;padding:2vmin 0;border-bottom:1px solid #e5e7eb;font-size:4vmin;font-weight:600}
.items li b{color:#c8913a;width:8vmin;flex:none}.items li div{flex:1;min-width:0}.items small{display:block;font-size:2.8vmin;font-weight:400;color:#6b7280}.items .free{color:#047857;font-weight:700}
aside{width:42%;display:flex;flex-direction:column;justify-content:flex-end;gap:2vmin;padding:4vmin;font-variant-numeric:tabular-nums}
.row{display:flex;justify-content:space-between;gap:16px;font-size:3.4vmin;color:#d1d5db}.row.less{color:#6ee7b7}
.thanks{flex:1;display:flex;flex-direction:column;justify-content:center;text-align:center;font-size:7vmin;font-weight:700}.thanks small{font-size:3vmin;font-weight:400;color:#9ca3af}
.pay{border-radius:3vmin;padding:3.5vmin;background:#2a2e35}.pay.gold{background:#c8913a;color:#1c1f24}
.pay div{display:flex;justify-content:space-between;font-size:3.6vmin;font-weight:600}.pay strong{display:block;text-align:right;font-size:min(8.5vmin,5.2vw)}
@media(orientation:portrait){.bill{flex-direction:column}aside{width:100%}.pay strong{font-size:8.5vmin}}`;

export const CUSTOMER_JS = `(() => {
  const KEY = 'dineflow.hub.customer';
  const LOST_AFTER = 15000;
  const $ = (id) => document.getElementById(id);
  let token = localStorage.getItem(KEY);
  let shown = '';
  let heard = Date.now();
  let idle = { kind: 'IDLE', businessName: null, branchName: null };

  const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k) => k !== null && k !== '')); return e; };
  const money = (n) => (n / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const row = (label, value, cls) => el('div', 'row ' + (cls || ''), el('span', '', label), el('span', '', value));

  function draw(v) {
    const now = JSON.stringify(v);
    if (now === shown) return;
    shown = now;
    idle = { kind: 'IDLE', businessName: v.businessName, branchName: v.branchName };
    if (v.kind === 'IDLE') {
      return $('show').replaceChildren(el('div', 'idle', el('p', '', v.businessName ? 'Welcome to' : 'Welcome'), v.businessName ? el('h1', '', v.businessName) : null, v.branchName ? el('p', 'branch', v.branchName) : null));
    }
    const paid = v.kind === 'PAID';
    const list = el('ul', '', ...v.lines.map((l) => el('li', '', el('b', '', l.quantity + ' ×'), el('div', '', l.name, l.free ? el('small', 'free', 'FREE') : null, l.detail ? el('small', '', l.detail) : null), el('span', '', money(l.amountMinor)))));
    const items = el('section', 'items', el('header', '', el('h1', '', v.businessName || 'Your order'), el('span', '', v.itemCount + (v.itemCount === 1 ? ' item' : ' items'))), list);
    const side = el('aside');
    if (paid) side.append(el('div', 'thanks', 'Thank you!', el('small', '', 'Receipt ' + v.receiptNo)));
    if (v.discountMinor > 0) side.append(row('Discount', '−' + money(v.discountMinor), 'less'));
    if (v.taxAddedMinor > 0) side.append(row('Tax', money(v.taxAddedMinor)));
    if (v.serviceChargeMinor > 0) side.append(row('Service charge ' + v.serviceChargeBasisPoints / 100 + '%', money(v.serviceChargeMinor)));
    if (paid || v.paidMinor > 0) side.append(row('Total', money(v.totalMinor)));
    if (!paid && v.paidMinor > 0) side.append(row('Paid', '−' + money(v.paidMinor)));
    if (paid && v.cashReceivedMinor > 0) side.append(row('Cash received', money(v.cashReceivedMinor)));
    if (!paid || v.changeMinor > 0) {
      const label = paid ? 'Your change' : v.kind === 'PAYING' || v.paidMinor > 0 ? 'To pay' : 'Total';
      const amount = el('strong', '', money(paid ? v.changeMinor : v.dueMinor));
      amount.id = 'amount';
      side.append(el('div', 'pay' + (v.kind === 'ORDER' ? '' : ' gold'), el('div', '', el('span', '', label), el('span', '', v.currencyCode)), amount));
    }
    $('show').replaceChildren(el('div', 'bill', items, side));
    list.scrollTop = list.scrollHeight; // the newest item stays in sight
  }

  function showPair() { shown = ''; $('show').replaceChildren(); $('state').textContent = ''; $('pair').hidden = false; }

  $('go').addEventListener('click', async () => {
    $('pairmsg').textContent = '';
    try {
      const res = await fetch('/hub/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('code').value.trim(), name: 'Customer display', kind: 'DISPLAY' }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message);
      token = body.token; localStorage.setItem(KEY, token); $('pair').hidden = true; heard = Date.now();
    } catch (e) { $('pairmsg').textContent = e.message; }
  });

  async function load() {
    if (token) {
      try {
        const res = await fetch('/hub/customer/view', { headers: { authorization: 'Bearer ' + token }, cache: 'no-store' });
        if (res.status === 401) { localStorage.removeItem(KEY); token = null; showPair(); }
        else if (res.ok) { draw(await res.json()); heard = Date.now(); $('state').textContent = ''; }
      } catch { /* the till is out of reach; see below */ }
      // A bill never stays up when the till has gone.
      if (token && Date.now() - heard > LOST_AFTER) { draw(idle); $('state').textContent = 'Waiting for the till…'; }
    }
    setTimeout(load, 1000);
  }
  document.addEventListener('click', () => { if (token && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => undefined); });
  if (!token) showPair();
  load();
})();`;
