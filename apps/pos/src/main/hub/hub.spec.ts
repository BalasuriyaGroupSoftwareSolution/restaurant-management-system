import { HubDevices, type HubDevice } from './hub-devices.js';
import { setUpSellingTill } from '../test-helpers.js';

function memoryDevices(now: () => number) {
  let saved: HubDevice[] = [];
  return new HubDevices({ load: () => saved.map((d) => ({ ...d })), save: (d) => (saved = d) }, now);
}

describe('Branch hub screens', () => {
  it('pairs a screen once with a fresh code; wrong codes run out; tokens can be withdrawn', () => {
    let now = Date.parse('2026-12-20T10:00:00Z');
    const devices = memoryDevices(() => now);
    expect(() => devices.pair('123456', 'Grill')).toThrow(/No pairing code/);
    const { code } = devices.startPairing();
    expect(code).toMatch(/^\d{6}$/);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) expect(() => devices.pair(wrong, 'x')).toThrow(/not right/);
    const { token, device } = devices.pair(code, ' Grill screen ');
    expect(device).toMatchObject({ name: 'Grill screen', kind: 'KDS', lastSeenAt: null });
    expect(token.length).toBeGreaterThan(40);
    expect(JSON.stringify(devices.list())).not.toContain('tokenHash');
    expect(() => devices.pair(code, 'again')).toThrow(/No pairing code/); // used up
    expect(devices.verify(token)?.id).toBe(device.id);
    expect(devices.verify(`${token}x`)).toBeNull();
    expect(devices.list()[0]!.lastSeenAt).toBe('2026-12-20T10:00:00.000Z');

    // Five wrong codes close it; an old code expires after ten minutes.
    const second = devices.startPairing().code;
    const bad = second === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect(() => devices.pair(bad, 'x')).toThrow();
    expect(() => devices.pair(second, 'x')).toThrow(/No pairing code/);
    const third = devices.startPairing().code;
    now += 11 * 60_000;
    expect(() => devices.pair(third, 'x')).toThrow(/No pairing code/);

    expect(devices.revoke(device.id)).toBe(true);
    expect(devices.verify(token)).toBeNull();
  });

  it('serves kitchen tickets to a paired screen over the network, and only to it', async () => {
    const t = await setUpSellingTill();
    const { pos } = t;
    await pos.pin.signIn('staff0000002', '1357'); // manager
    expect((await pos.setHub(true, 0)).ok).toBe(false); // a real port only
    const status = async () => pos.hubStatus();
    // Port 0 is refused above; use a random high port for the test.
    const port = 20000 + Math.floor(Math.random() * 20000);
    expect(await pos.setHub(true, port)).toEqual({ ok: true });
    expect((await status()).running).toBe(true);
    const base = `http://127.0.0.1:${port}`;

    let order = pos.orders.create({ channel: 'DINE_IN', tableLabel: '7' });
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 1, modifierIds: [] });
    order = pos.orders.sendToKitchen(order.id);
    const ticketId = order.kitchenTickets[0]!.id;

    expect((await fetch(`${base}/kds`)).headers.get('content-security-policy')).toContain("default-src 'self'");
    expect((await fetch(`${base}/hub/kitchen/tickets`)).status).toBe(401);
    const code = pos.hubPairingCode();
    if (!code.ok) throw new Error(code.message);
    const pair = await fetch(`${base}/hub/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.code, name: 'Kitchen TV' }) });
    expect(pair.status).toBe(201);
    const { token } = (await pair.json()) as { token: string };
    const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

    const tickets = (await (await fetch(`${base}/hub/kitchen/tickets`, { headers: auth })).json()) as { id: string; tableLabel: string; status: string }[];
    expect(tickets.map((x) => [x.id, x.tableLabel, x.status])).toEqual([[ticketId, '7', 'NEW']]);
    const bump = await fetch(`${base}/hub/kitchen/tickets/${ticketId}/status`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'PREPARING' }) });
    expect(bump.status).toBe(200);
    expect(pos.orders.ticket(ticketId).status).toBe('PREPARING');
    const skip = await fetch(`${base}/hub/kitchen/tickets/${ticketId}/status`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'DONE' }) });
    expect(skip.status).toBe(409);
    expect((await fetch(`${base}/hub/kitchen/tickets/${ticketId}/status`, { method: 'POST', headers: auth, body: 'x'.repeat(5000) })).status).toBe(413);

    // A cashier cannot change the hub; disconnecting a screen locks it out.
    await pos.pin.signIn('staff0000001', '2580');
    expect(pos.hubPairingCode().ok).toBe(false);
    await pos.pin.signIn('staff0000002', '1357');
    const device = (await status()).devices[0]!;
    expect(device.name).toBe('Kitchen TV');
    expect(pos.hubRemoveDevice(device.id).ok).toBe(true);
    expect((await fetch(`${base}/hub/kitchen/tickets`, { headers: auth })).status).toBe(401);

    expect(await pos.setHub(false, port)).toEqual({ ok: true });
    expect((await status()).running).toBe(false);
    pos.close();
  });

  it('another till sends its tickets to the hub till; screen bumps go back to it', async () => {
    const hubTill = await setUpSellingTill();
    const other = await setUpSellingTill();
    await hubTill.pos.pin.signIn('staff0000002', '1357');
    await other.pos.pin.signIn('staff0000002', '1357');
    const port = 20000 + Math.floor(Math.random() * 20000);
    expect(await hubTill.pos.setHub(true, port)).toEqual({ ok: true });
    const base = `http://127.0.0.1:${port}`;

    // A kitchen screen on the hub till.
    const screenCode = hubTill.pos.hubPairingCode();
    if (!screenCode.ok) throw new Error(screenCode.message);
    const { token } = (await (await fetch(`${base}/hub/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: screenCode.code, name: 'Pass' }) })).json()) as { token: string };
    const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    // A screen cannot pretend to be a till.
    expect((await fetch(`${base}/hub/remote/tickets`, { method: 'PUT', headers: auth, body: JSON.stringify({ tickets: [] }) })).status).toBe(403);

    // The other till connects with a code and its ticket shows on the screen.
    expect((await other.pos.hubConnect(`127.0.0.1:${port}`, '000000')).ok).toBe(false);
    const tillCode = hubTill.pos.hubPairingCode();
    if (!tillCode.ok) throw new Error(tillCode.message);
    let order = other.pos.orders.create({ channel: 'DINE_IN', tableLabel: '12' });
    order = other.pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 2, modifierIds: [] });
    order = other.pos.orders.sendToKitchen(order.id);
    const ticketId = order.kitchenTickets[0]!.id;
    expect(await other.pos.hubConnect(`127.0.0.1:${port}`, tillCode.code)).toEqual({ ok: true });
    expect(other.pos.hubStatus().forward).toMatchObject({ url: base, error: null });
    expect(hubTill.pos.hubStatus().devices.map((d) => d.kind).sort()).toEqual(['KDS', 'TILL']);

    const seen = (await (await fetch(`${base}/hub/kitchen/tickets`, { headers: auth })).json()) as { id: string; tableLabel: string; status: string }[];
    expect(seen.map((x) => [x.id, x.tableLabel, x.status])).toEqual([[ticketId, '12', 'NEW']]);

    // Bumped on the screen: the hub shows it at once, the other till takes it on its next round trip.
    expect((await fetch(`${base}/hub/kitchen/tickets/${ticketId}/status`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'PREPARING' }) })).status).toBe(200);
    expect((await fetch(`${base}/hub/kitchen/tickets/${ticketId}/status`, { method: 'POST', headers: auth, body: JSON.stringify({ status: 'DONE' }) })).status).toBe(409);
    expect(other.pos.orders.ticket(ticketId).status).toBe('NEW');
    expect(await other.pos.hubForwardOnce()).toBe(true);
    expect(other.pos.orders.ticket(ticketId).status).toBe('PREPARING');
    const after = (await (await fetch(`${base}/hub/kitchen/tickets`, { headers: auth })).json()) as { status: string }[];
    expect(after.map((x) => x.status)).toEqual(['PREPARING']);

    // Disconnecting the till on the hub removes its tickets from the screens.
    const tillDevice = hubTill.pos.hubStatus().devices.find((d) => d.kind === 'TILL')!;
    expect(hubTill.pos.hubRemoveDevice(tillDevice.id).ok).toBe(true);
    expect(await (await fetch(`${base}/hub/kitchen/tickets`, { headers: auth })).json()).toEqual([]);
    expect(await other.pos.hubForwardOnce()).toBe(false);
    expect(other.pos.hubStatus().forward?.error).toMatch(/not connected/);
    hubTill.pos.close();
    other.pos.close();
  });

  it('sends kitchen tickets through the cloud for screens paired in the portal, and takes their bumps on', async () => {
    const t = await setUpSellingTill();
    const { pos, cloud } = t;
    await pos.pin.signIn('staff0000001', '2580'); // cashier
    expect((await pos.setKitchenCloud(true)).ok).toBe(false);
    await pos.pin.signIn('staff0000002', '1357'); // manager
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 1, modifierIds: [] });
    order = pos.orders.sendToKitchen(order.id);
    const ticketId = order.kitchenTickets[0]!.id;
    expect(await pos.setKitchenCloud(true)).toEqual({ ok: true });
    expect((cloud.kitchenRelay.tickets as { id: string }[]).map((x) => x.id)).toEqual([ticketId]);
    expect(pos.hubStatus().cloud).toMatchObject({ enabled: true, error: null });

    cloud.kitchenRelay.bumps = [{ ticketId, status: 'PREPARING' }];
    expect(await pos.hubCloudOnce()).toBe(true);
    expect(pos.orders.ticket(ticketId).status).toBe('PREPARING');

    cloud.mode = 'offline';
    expect(await pos.hubCloudOnce()).toBe(false);
    expect(pos.hubStatus().cloud.error).toBeTruthy();
    cloud.mode = 'ok';
    expect(await pos.setKitchenCloud(false)).toEqual({ ok: true });
    expect(await pos.hubCloudOnce()).toBe(false); // off: nothing sent
    pos.close();
  });

  it('a customer display on the shop Wi-Fi sees the bill, and nothing else', async () => {
    const { pos } = await setUpSellingTill();
    await pos.pin.signIn('staff0000002', '1357');
    const port = 20000 + Math.floor(Math.random() * 20000);
    expect(await pos.setHub(true, port)).toEqual({ ok: true });
    const base = `http://127.0.0.1:${port}`;
    expect(await (await fetch(`${base}/customer`)).text()).toContain('/customer.js');
    expect((await fetch(`${base}/hub/customer/view`)).status).toBe(401);
    const code = pos.hubPairingCode();
    if (!code.ok) throw new Error(code.message);
    const pair = await fetch(`${base}/hub/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.code, kind: 'DISPLAY' }) });
    const { token, device } = (await pair.json()) as { token: string; device: { name: string; kind: string } };
    expect(device).toMatchObject({ name: 'Customer display', kind: 'DISPLAY' });
    const headers = { authorization: `Bearer ${token}` };
    const view = async () => (await (await fetch(`${base}/hub/customer/view`, { headers })).json()) as { kind: string; totalMinor?: number };
    expect((await view()).kind).toBe('IDLE');

    let order = pos.orders.create({ channel: 'DINE_IN', tableLabel: '7', customerName: 'Ruwan' });
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 1, modifierIds: [] });
    pos.showCustomer(order.id, 'ORDER');
    expect(await view()).toMatchObject({ kind: 'ORDER', totalMinor: order.totalMinor });
    expect(JSON.stringify(await view())).not.toContain('Ruwan');
    for (const path of ['/hub/kitchen/tickets', '/hub/kitchen/stations']) expect((await fetch(base + path, { headers })).status).toBe(403);
    await pos.setHub(false, port);
    pos.close();
  });
});
