// Sets up the seeded demo restaurant on a local API for the browser test. Never run it against a live server.
export const API = process.env.API ?? 'http://localhost:4010';
if (!/^http:\/\/localhost:/.test(API)) throw new Error('This test only runs against localhost');

export async function login(email, password) {
  const headers = { 'content-type': 'application/json', origin: 'http://localhost:4000' };
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers, body: JSON.stringify({ userEmail: email, password }) });
  if (!r.ok) throw new Error(`login ${r.status} ${await r.text()}`);
  headers.cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const call = async (method, path, body) => {
    const res = await fetch(API + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path} ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : null;
  };
  return { call, useTenant: (id) => (headers['x-dineflow-tenant'] = id) };
}

/** Staff with PINs, tables, a waiter phone, a kitchen screen and a fresh till with its pairing code. */
export async function prepare(owner, branchId, code) {
  const { call } = owner;
  const have = new Map((await call('GET', '/staff')).map((s) => [s.displayName, s]));
  for (const [name, role, pin] of [['Kumari', 'MANAGER', '1357'], ['Nimal', 'CASHIER', '2580'], ['Saman', 'WAITER', '4826']]) {
    const s = have.get(name) ?? (await call('POST', '/staff', { displayName: name, role, branchId }));
    await call('PUT', `/staff/${s.id}/pin`, { pin });
    have.set(name, s);
  }
  const roles = await call('GET', '/role-permissions');
  const manager = roles.find((r) => r.role === 'MANAGER');
  if (!manager.permissions.includes('settings.manage')) {
    await call('PUT', '/role-permissions/MANAGER', { permissions: [...manager.permissions, 'settings.manage'], maxDiscountPercent: manager.maxDiscountPercent });
  }
  const plans = await call('GET', `/branches/${branchId}/floor-plans`);
  if (!plans[0]?.tables?.length) {
    const plan = plans[0] ?? (await call('POST', `/branches/${branchId}/floor-plans`, { name: 'Main hall' }));
    await call('PATCH', `/floor-plans/${plan.id}`, { name: 'Main hall', width: 28, height: 16 });
    for (const [label, x] of [['T1', 2], ['T2', 8], ['T3', 14]]) await call('POST', `/floor-plans/${plan.id}/tables`, { label, seats: 4, shape: 'SQUARE', x, y: 2, w: 4, h: 4 });
  }
  const waiter = await call('POST', `/branches/${branchId}/ordering-devices`, { kind: 'WAITER', name: 'Waiter phone' });
  const kitchen = await call('POST', `/branches/${branchId}/kitchen-screens`, { name: 'Kitchen TV' });
  const till = await call('POST', '/terminals', { branchId, name: `Tablet ${code}`, code });
  const { pairingCode } = await call('POST', `/terminals/${till.id}/pairing-code`);
  return { staff: Object.fromEntries(have), waiter: waiter.token, kitchen: kitchen.token, till, pairingCode };
}

export async function device(token, method, path, body) {
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
