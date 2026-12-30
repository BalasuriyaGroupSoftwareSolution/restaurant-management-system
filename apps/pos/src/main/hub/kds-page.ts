/**
 * The kitchen screen a tablet or TV opens from the hub till:
 * http://<till address>:<port>/kds. Plain HTML and script with no build step;
 * all text from orders goes in with textContent, never as HTML.
 */
export const KDS_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DineFlow kitchen</title>
<link rel="stylesheet" href="/kds.css">
</head>
<body>
<header><strong>DineFlow kitchen</strong><select id="station" aria-label="Station"><option value="">All stations</option></select><span id="state"></span></header>
<section id="pair" hidden>
  <h1>Connect this screen</h1>
  <p>On the till, open Till settings, turn on Screens on Wi-Fi, and press Show code.</p>
  <label>Code <input id="code" inputmode="numeric" maxlength="6" autocomplete="off"></label>
  <label>Name of this screen <input id="name" maxlength="40" value="Kitchen screen"></label>
  <button id="go">Connect</button>
  <p id="pairmsg" role="alert"></p>
</section>
<main id="tickets"></main>
<script src="/kds.js"></script>
</body>
</html>`;

export const KDS_CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#f3f4f6;color:#111827}
header{display:flex;gap:12px;align-items:center;padding:10px 16px;background:#111827;color:#fff}
header select{font:inherit;padding:4px 8px;border-radius:8px}#state{margin-left:auto;font-size:14px;opacity:.8}
#pair{max-width:420px;margin:48px auto;background:#fff;padding:24px;border-radius:16px}#pair label{display:flex;flex-direction:column;gap:4px;margin:12px 0;font-weight:600}
#pair input{font:inherit;font-size:20px;padding:8px;border:1px solid #d1d5db;border-radius:8px}#pair button{width:100%;padding:12px;font:inherit;font-weight:700;border:0;border-radius:10px;background:#111827;color:#fff}
#pairmsg{color:#b91c1c}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;padding:12px}
.t{background:#fff;border-radius:14px;border:3px solid transparent;display:flex;flex-direction:column}.t.amber{border-color:#f59e0b}.t.red{border-color:#dc2626}.t.cancel{border-color:#dc2626;background:#fef2f2}
.t h2{margin:0;padding:10px 12px;font-size:18px;display:flex;justify-content:space-between}.t ul{margin:0;padding:0 12px 8px 30px;flex:1}.t li{margin:4px 0;font-size:18px}
.t li.void{text-decoration:line-through;opacity:.5}.t small{display:block;color:#6b7280;font-size:14px}.t .note{color:#b45309}
.t button{margin:8px;padding:12px;font:inherit;font-size:18px;font-weight:700;border:0;border-radius:10px;background:#111827;color:#fff}
.t .back{background:#e5e7eb;color:#111827}.row{display:flex}.row button{flex:1}`;

export const KDS_JS = `(() => {
  const KEY = 'dineflow.hub.token';
  const $ = (id) => document.getElementById(id);
  let token = localStorage.getItem(KEY);
  let stations = [];
  const NEXT = { NEW: 'PREPARING', PREPARING: 'READY', READY: 'DONE' };
  const LABEL = { NEW: 'Start', PREPARING: 'Ready', READY: 'Done' };
  const BACK = { PREPARING: 'NEW', READY: 'PREPARING' };

  async function call(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } });
    if (res.status === 401) { localStorage.removeItem(KEY); token = null; showPair(); throw new Error('Not connected'); }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.message || res.statusText);
    return body;
  }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function showPair() { $('pair').hidden = false; $('tickets').replaceChildren(); }

  $('go').addEventListener('click', async () => {
    $('pairmsg').textContent = '';
    try {
      const r = await call('/hub/pair', { method: 'POST', body: JSON.stringify({ code: $('code').value.trim(), name: $('name').value }) });
      token = r.token; localStorage.setItem(KEY, token); $('pair').hidden = true; await load();
    } catch (e) { $('pairmsg').textContent = e.message; }
  });

  async function load() {
    if (!token) return showPair();
    try {
      if (!stations.length) {
        stations = await call('/hub/kitchen/stations');
        for (const s of stations) { const o = el('option', '', s.name); o.value = s.code; $('station').append(o); }
      }
      const st = $('station').value;
      const tickets = await call('/hub/kitchen/tickets' + (st ? '?station=' + encodeURIComponent(st) : ''));
      render(tickets);
      ring(tickets);
      $('state').textContent = 'Updated ' + new Date().toLocaleTimeString();
    } catch (e) { $('state').textContent = e.message; }
  }

  // A bell for new tickets. Browsers stay silent until the screen is touched once.
  let audio = null;
  let known = null;
  function ring(tickets) {
    const fresh = known && tickets.some((t) => !known.has(t.id));
    known = new Set([...(known || []), ...tickets.map((t) => t.id)]);
    if (!fresh || !audio || audio.state !== 'running') return;
    [[0, 880], [0.18, 1175]].forEach(([at, pitch]) => {
      const tone = audio.createOscillator(); const level = audio.createGain(); const t = audio.currentTime + at;
      tone.frequency.value = pitch;
      level.gain.setValueAtTime(0.0001, t); level.gain.exponentialRampToValueAtTime(0.5, t + 0.02); level.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      tone.connect(level).connect(audio.destination); tone.start(t); tone.stop(t + 0.55);
    });
  }
  document.addEventListener('pointerdown', () => { try { audio = audio || new AudioContext(); audio.resume(); } catch { /* no sound here */ } });

  function render(tickets) {
    const now = Date.now();
    const cards = tickets.map((t) => {
      const target = (stations.find((s) => s.code === t.station) || {}).targetMinutes || 20;
      const mins = Math.floor((now - Date.parse(t.createdAt)) / 60000);
      const tone = t.kind === 'CANCEL' ? 'cancel' : mins >= target ? 'red' : mins >= Math.ceil(target * 2 / 3) ? 'amber' : '';
      const card = el('article', 't ' + tone);
      const h = el('h2'); h.append(el('span', '', '#' + t.number + ' ' + (t.tableLabel ? 'Table ' + t.tableLabel : (t.customerName || t.receiptNo)))); h.append(el('span', '', mins + ' min'));
      card.append(h);
      card.append(el('small', '', ((stations.find((s) => s.code === t.station) || {}).name || t.station) + ' · ' + t.status.toLowerCase() + (t.kind === 'CANCEL' ? ' · CANCEL' : '')));
      const ul = el('ul');
      for (const l of t.lines) {
        const li = el('li', l.voided ? 'void' : '', l.quantity + ' × ' + l.name + (l.variantName ? ' (' + l.variantName + ')' : ''));
        for (const m of l.modifiers) li.append(el('small', '', '+ ' + m));
        if (l.note) li.append(el('small', 'note', l.note));
        ul.append(li);
      }
      card.append(ul);
      const row = el('div', 'row');
      if (BACK[t.status]) { const b = el('button', 'back', 'Back'); b.onclick = () => move(t.id, BACK[t.status]); row.append(b); }
      const n = el('button', '', LABEL[t.status]); n.onclick = () => move(t.id, NEXT[t.status]); row.append(n);
      card.append(row);
      return card;
    });
    $('tickets').replaceChildren(...cards);
  }

  async function move(id, status) {
    try { await call('/hub/kitchen/tickets/' + encodeURIComponent(id) + '/status', { method: 'POST', body: JSON.stringify({ status }) }); } catch (e) { $('state').textContent = e.message; }
    await load();
  }

  $('station').addEventListener('change', load);
  load();
  setInterval(load, 3000);
})();`;
