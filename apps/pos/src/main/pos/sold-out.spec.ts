/** Taking an item off sale from the till, for the whole branch. */
import { setUpSellingTill } from '../test-helpers.js';

describe('Sold out', () => {
  it('takes an item off the menu, keeps it listed so it can come back, and needs the internet', async () => {
    const { pos, cloud } = await setUpSellingTill();
    const before = pos.saleItems();
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((i) => !i.soldOut && i.category)).toBe(true);
    const item = before[0]!;

    expect(await pos.setSoldOut(item.productId, true)).toMatchObject({ ok: true });
    expect(pos.menu()!.products.some((p) => p.id === item.productId)).toBe(false);
    expect(pos.saleItems().find((i) => i.productId === item.productId)).toMatchObject({ name: item.name, soldOut: true });

    cloud.mode = 'offline';
    expect(await pos.setSoldOut(item.productId, false)).toMatchObject({ ok: false });
    expect(pos.saleItems().find((i) => i.productId === item.productId)!.soldOut).toBe(true);

    cloud.mode = 'ok';
    expect(await pos.setSoldOut(item.productId, false)).toMatchObject({ ok: true });
    expect(pos.menu()!.products.some((p) => p.id === item.productId)).toBe(true);

    pos.pin.signOut();
    expect(await pos.setSoldOut(item.productId, true)).toMatchObject({ ok: false });
    pos.close();
  });
});
