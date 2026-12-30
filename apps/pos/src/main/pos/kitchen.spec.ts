import { PRODUCT_BASE, fakeNetworkPrinter, setUpSellingTill } from '../test-helpers.js';

const KUMARI = { staffId: 'staff0000002', pin: '1357' };

async function kitchenTill() {
  const t = await setUpSellingTill();
  // Tea is made at the bar; everything else in the main kitchen.
  t.cloud.change({ entity: 'product', row: { ...PRODUCT_BASE, id: 'p-tea', categoryId: 'cat-drinks', name: 'Tea', priceMinor: 25000, sortOrder: 0, unitCode: 'CUP', kitchenStation: 'BAR' } });
  await t.pos.pullMenu();
  const main = await fakeNetworkPrinter();
  const bar = await fakeNetworkPrinter();
  await t.pos.pin.signIn('staff0000002', '1357');
  expect(t.pos.setKitchenPrinter('main', { type: 'NETWORK', host: '127.0.0.1', port: main.port, columns: 48 }).ok).toBe(true);
  expect(t.pos.setKitchenPrinter('BAR', { type: 'NETWORK', host: '127.0.0.1', port: bar.port, columns: 32 }).ok).toBe(true);
  await t.pos.pin.signIn('staff0000001', '2580');
  return { ...t, main, bar };
}

describe('Kitchen tickets', () => {
  it('sends one ticket per station, prints each on its own printer, and only new items next time', async () => {
    const { pos, main, bar } = await kitchenTill();
    let order = pos.orders.create({ channel: 'DINE_IN', tableLabel: '5' });
    order = pos.orders.addLine(order.id, { productId: 'p-fried-rice', quantity: 2, modifierIds: ['mod-egg'], note: 'no chilli' });
    order = pos.orders.addLine(order.id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    expect(order.kitchenTickets.map((t) => [t.station, t.number, t.kind, t.status])).toEqual([
      ['MAIN', 1, 'NEW', 'NEW'],
      ['BAR', 2, 'NEW', 'NEW'],
    ]);
    expect((await pos.printKitchenTickets(order.id)).ok).toBe(true);
    await main.settle();
    const kitchen = main.jobs[0]!.toString('latin1');
    expect(kitchen).toContain('#1 TABLE 5');
    expect(kitchen).toContain('2 x Fried rice');
    expect(kitchen).toContain('+ Egg');
    expect(kitchen).toContain('NOTE: no chilli');
    expect(kitchen).not.toContain('1,350.00'); // no prices in the kitchen
    expect(bar.jobs[0]!.toString('latin1')).toContain('1 x Tea');
    expect(pos.orders.kitchenTickets().every((t) => t.printed)).toBe(true);

    // Printing again does nothing; only a new item makes a new ticket.
    await pos.printKitchenTickets(order.id);
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    await pos.printKitchenTickets(order.id);
    await main.settle();
    expect(main.jobs).toHaveLength(2);
    expect(main.jobs[1]!.toString('latin1')).toContain('1 x Biryani');
    expect(main.jobs[1]!.toString('latin1')).not.toContain('Fried rice');
    await main.close();
    await bar.close();
    pos.close();
  });

  it('tells the kitchen to stop when a sent item is voided', async () => {
    const { pos, main, bar } = await kitchenTill();
    let order = pos.orders.create({ channel: 'TAKEAWAY', customerName: 'Saman' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    order = await pos.orders.voidLine(order.id, order.lines[0]!.id, 'Customer changed mind', KUMARI);
    expect(order.kitchenTickets.map((t) => t.kind)).toEqual(['NEW', 'CANCEL']);
    await pos.printKitchenTickets(order.id);
    await main.settle();
    const cancel = main.jobs.at(-1)!.toString('latin1');
    expect(cancel).toContain('*** CANCEL ***');
    expect(cancel).toContain('TAKEAWAY Saman');
    expect(cancel).toContain('1 x Biryani');
    // On the screen the original ticket shows the item struck through.
    expect(pos.orders.kitchenTickets()[0]!.lines[0]!.voided).toBe(true);
    await main.close();
    await bar.close();
    pos.close();
  });

  it('moves a ticket one step at a time, records the times, and sends them to the cloud', async () => {
    const { pos, clock, main, bar } = await kitchenTill();
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    const id = order.kitchenTickets[0]!.id;
    expect(() => pos.orders.setTicketStatus(id, 'READY')).toThrow(/cannot go from NEW to READY/);
    clock.now += 60_000;
    expect(pos.orders.setTicketStatus(id, 'PREPARING').startedAt).not.toBeNull();
    clock.now += 8 * 60_000;
    expect(pos.orders.setTicketStatus(id, 'READY').readyAt).not.toBeNull();
    const back = pos.orders.setTicketStatus(id, 'PREPARING'); // tapped by mistake
    expect(back.readyAt).toBeNull();
    pos.orders.setTicketStatus(id, 'READY');
    const done = pos.orders.setTicketStatus(id, 'DONE');
    expect(done.doneAt).not.toBeNull();
    expect(pos.orders.kitchenTickets()).toHaveLength(0);
    expect(pos.orders.doneTickets()[0]!.id).toBe(id);

    const last = pos.database.prepare(`SELECT type, payload FROM outbox ORDER BY seq DESC LIMIT 1`).get() as { type: string; payload: string };
    expect(last.type).toBe('order.kitchen_status');
    expect(JSON.parse(last.payload).kitchenTickets[0]).toMatchObject({ status: 'DONE' });
    await main.close();
    await bar.close();
    pos.close();
  });

  it('keeps a ticket on screen, marked not printed, when the printer is off; reprint works later', async () => {
    const { pos, main, bar } = await kitchenTill();
    await main.close();
    let order = pos.orders.create({ channel: 'TAKEAWAY' });
    order = pos.orders.addLine(order.id, { productId: 'p-biryani', quantity: 1 });
    order = pos.orders.sendToKitchen(order.id);
    const printed = await pos.printKitchenTickets(order.id);
    expect(printed).toMatchObject({ ok: false, message: expect.stringMatching(/Kitchen ticket not printed yet \(MAIN/) });
    expect(order.status).toBe('SENT_TO_KITCHEN'); // the order is sent whatever the printer does
    expect(pos.orders.kitchenTickets()[0]).toMatchObject({ printed: false });

    const again = await fakeNetworkPrinter();
    await pos.pin.signIn('staff0000002', '1357');
    pos.setKitchenPrinter('MAIN', { type: 'NETWORK', host: '127.0.0.1', port: again.port, columns: 48 });
    expect((await pos.reprintKitchenTicket(order.kitchenTickets[0]!.id)).ok).toBe(true);
    await again.settle();
    expect(again.jobs[0]!.toString('latin1')).toContain('1 x Biryani');
    await again.close();
    await bar.close();
    pos.close();
  });

  it('starts ticket numbers again each trading day', async () => {
    const { pos, clock, main, bar } = await kitchenTill();
    const send = () => {
      const o = pos.orders.create({ channel: 'TAKEAWAY' });
      pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
      return pos.orders.sendToKitchen(o.id).kitchenTickets[0]!.number;
    };
    expect([send(), send()]).toEqual([1, 2]);
    clock.now += 24 * 3_600_000;
    await pos.checkIn();
    expect(send()).toBe(1);
    await main.close();
    await bar.close();
    pos.close();
  });
  it('keeps the station names and target times from the cloud, also when an older cloud sends none', async () => {
    const t = await setUpSellingTill();
    expect(t.pos.kitchenStations()).toEqual([]);
    t.cloud.kitchenStations = [{ code: 'GRILL', name: 'Grill', targetMinutes: 12 }];
    await t.pos.checkIn();
    expect(t.pos.kitchenStations()).toEqual([{ code: 'GRILL', name: 'Grill', targetMinutes: 12 }]);
    t.cloud.kitchenStations = undefined;
    await t.pos.checkIn();
    expect(t.pos.kitchenStations()).toEqual([{ code: 'GRILL', name: 'Grill', targetMinutes: 12 }]);
    t.cloud.kitchenStations = [];
    await t.pos.checkIn();
    expect(t.pos.kitchenStations()).toEqual([]);
    t.pos.close();
  });
  it('keeps the floor plans from the check-in for the table view', async () => {
    const t = await setUpSellingTill();
    expect(t.pos.floorPlans()).toEqual([]);
    const plan = { id: 'fp1', name: 'Inside', width: 10, height: 6, tables: [{ id: 'tb1', label: '4', seats: 4, shape: 'ROUND', x: 1, y: 2, w: 1, h: 1 }] };
    t.cloud.floorPlans = [plan];
    await t.pos.checkIn();
    expect(t.pos.floorPlans()).toEqual([plan]);
    // An order at table 4 keeps its label for the table view.
    expect(t.pos.orders.create({ channel: 'DINE_IN', tableLabel: '4', guests: 3 })).toMatchObject({ tableLabel: '4', guests: 3 });
    expect(t.pos.orders.listOpen().map((o) => o.tableLabel)).toEqual(['4']);
    t.pos.close();
  });
  it('keeps the next bookings from the check-in and drops the ones that have ended', async () => {
    const t = await setUpSellingTill();
    const now = t.clock.now;
    const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
    t.cloud.reservations = [
      { reference: 'OLD123', guestName: 'Gone', partySize: 2, startsAt: at(-120), durationMinutes: 90, tableIds: ['tb1'], status: 'BOOKED' },
      { reference: 'NEW123', guestName: 'Perera', partySize: 4, startsAt: at(60), durationMinutes: 90, tableIds: ['tb1'], status: 'BOOKED' },
    ];
    await t.pos.checkIn();
    expect(t.pos.reservations().map((r) => r.guestName)).toEqual(['Perera']);
    t.pos.close();
  });

  it('prints a ticket by itself, once, when a printer that was off is back', async () => {
    const { pos, clock, main, bar } = await kitchenTill();
    await main.close();
    const send = () => {
      const o = pos.orders.create({ channel: 'TAKEAWAY' });
      pos.orders.addLine(o.id, { productId: 'p-biryani', quantity: 1 });
      return pos.orders.sendToKitchen(o.id).id;
    };
    expect(await pos.printKitchenTickets(send())).toMatchObject({ ok: false, message: expect.stringContaining('prints by itself') as string });
    await pos.printAgain(); // still off
    const back = await fakeNetworkPrinter();
    await pos.pin.signIn('staff0000002', '1357');
    pos.setKitchenPrinter('MAIN', { type: 'NETWORK', host: '127.0.0.1', port: back.port, columns: 48 });
    await Promise.all([pos.printAgain(), pos.printAgain()]);
    await pos.printAgain();
    await back.settle();
    expect(back.jobs).toHaveLength(1);

    // Half an hour later nobody wants it on paper any more.
    await back.close();
    await pos.printKitchenTickets(send());
    clock.now += 31 * 60_000;
    const late = await fakeNetworkPrinter();
    pos.setKitchenPrinter('MAIN', { type: 'NETWORK', host: '127.0.0.1', port: late.port, columns: 48 });
    await pos.printAgain();
    await late.settle();
    expect(late.jobs).toHaveLength(0);
    await late.close();
    await bar.close();
    pos.close();
  });
});
