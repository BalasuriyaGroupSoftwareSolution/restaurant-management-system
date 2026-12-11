import { setUpSellingTill } from '../test-helpers.js';

const KUMARI = { id: 'staff0000002', pin: '1357' }; // MANAGER, may see purchase summaries
const NIMAL = { id: 'staff0000001', pin: '2580' }; // CASHIER

describe('Customers on the till', () => {
  it('puts a customer saved offline on an order, and moves the order to the cloud id once synced', async () => {
    const { pos, cloud } = await setUpSellingTill();
    cloud.mode = 'offline';
    const { customer } = await pos.saveCustomer({ name: 'Saman Perera', phone: '077 123 4567', email: 'Saman@Example.com', marketingConsent: true });
    expect(customer).toMatchObject({ code: null, email: 'saman@example.com', marketingConsent: true, status: 'ACTIVE' });

    // The name and phone come from the saved customer, not from what was typed.
    const order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id, customerName: 'someone else' });
    expect(order).toMatchObject({ customerId: customer.id, customerName: 'Saman Perera', customerPhone: '077 123 4567' });

    cloud.mode = 'ok';
    await pos.pullMenu();
    const synced = pos.searchCustomers('C1')[0]!;
    expect(synced).toMatchObject({ id: 'cloud-customer-1', code: 'C00001', name: 'Saman Perera' });
    expect(pos.orders.get(order.id).customerId).toBe('cloud-customer-1');
    expect(pos.getCustomer('cloud-customer-1')?.name).toBe('Saman Perera');
    pos.close();
  });

  it('refuses unknown or deactivated customers, and removes erased ones from the till', async () => {
    const { pos, cloud } = await setUpSellingTill();
    expect(() => pos.orders.create({ channel: 'TAKEAWAY', customerId: 'not-a-customer' })).toThrow(/not saved/);
    const { customer } = await pos.saveCustomer({ name: 'Nimali Silva', phone: '0712345678', deliveryAddress: '1 Hill St' });
    expect(customer.code).toBe('C00001');
    const order = pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id });
    // Removing the customer keeps the order as a walk-in.
    expect(pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', customerId: null }).customerId).toBeNull();
    pos.orders.updateDetails(order.id, { channel: 'TAKEAWAY', customerId: customer.id });

    cloud.editCustomer('0712345678', { status: 'INACTIVE' });
    await pos.pullMenu();
    expect(pos.searchCustomers('0712345678')).toEqual([]);
    expect(() => pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id })).toThrow(/deactivated/);
    await expect(pos.saveCustomer({ name: 'Nimali', phone: '0712345678' })).rejects.toThrow(/deactivated/);

    cloud.editCustomer('0712345678', { status: 'ERASED', name: 'Erased customer', phone: '' });
    await pos.pullMenu();
    expect(pos.getCustomer(customer.id)).toBeNull();
    expect(pos.orders.get(order.id)).toMatchObject({ customerName: null, customerPhone: null });
    pos.close();
  });

  it('asks the cloud only for customers changed since the last sync', async () => {
    const { pos, cloud } = await setUpSellingTill();
    await pos.saveCustomer({ name: 'A One', phone: '0770000001' });
    const before = cloud.calls.length;
    await pos.pullMenu();
    const asked = cloud.calls.slice(before).filter((u) => new URL(u).pathname.endsWith('/sync/customers'));
    expect(asked.some((u) => new URL(u).searchParams.has('since'))).toBe(true);
    pos.close();
  });

  it('shows the purchase summary only to staff allowed to see it, from this till when offline', async () => {
    const { pos, cloud } = await setUpSellingTill();
    const { customer } = await pos.saveCustomer({ name: 'Saman Perera', phone: '0771234567' });
    expect(await pos.customerSummary(customer.id)).toEqual({ ok: false, reason: 'NOT_ALLOWED' });

    pos.shifts.open(0);
    for (const quantity of [1, 2]) {
      const order = pos.orders.addLine(pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id }).id, { productId: 'p-biryani', quantity });
      await pos.pay(order.id, { method: 'CASH', tenderedMinor: order.totalMinor });
    }
    pos.orders.addLine(pos.orders.create({ channel: 'TAKEAWAY', customerId: customer.id }).id, { productId: 'p-tea', variantId: 'v-tea-large', quantity: 1 }); // not paid: not counted

    pos.pin.signOut();
    await pos.pin.signIn(KUMARI.id, KUMARI.pin);
    cloud.summaries.set(customer.id, { customerId: customer.id, source: 'CLOUD', orders: 9, totalSpendMinor: 900000, averageOrderMinor: 100000, firstPurchaseAt: null, lastPurchaseAt: null, favouriteProducts: [], segments: ['VIP'] });
    expect(await pos.customerSummary(customer.id)).toMatchObject({ ok: true, summary: { source: 'CLOUD', orders: 9, segments: ['VIP'] } });

    cloud.mode = 'offline';
    const offline = await pos.customerSummary(customer.id);
    expect(offline).toMatchObject({ ok: true, summary: { source: 'THIS_TILL', orders: 2, totalSpendMinor: 540000, averageOrderMinor: 270000 } });
    expect(offline.ok && offline.summary.favouriteProducts).toEqual([{ id: 'p-biryani', name: 'Biryani', orders: 2 }]);
    expect(await pos.customerSummary('nobody')).toEqual({ ok: false, reason: 'NOT_FOUND' });
    pos.pin.signOut();
    await pos.pin.signIn(NIMAL.id, NIMAL.pin);
    pos.close();
  });
});
