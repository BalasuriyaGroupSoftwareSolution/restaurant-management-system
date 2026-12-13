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
});
