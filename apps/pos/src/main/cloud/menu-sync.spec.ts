import { join } from 'node:path';
import { findVariant, MENU_PULL_INTERVAL_MS } from '@dineflow/shared-types';
import { PosService } from '../pos/pos-service.js';
import { CloudClient } from './cloud-client.js';
import { FakeCloud, FakeProtector, keyStore, PRODUCT_BASE, tempDir } from '../test-helpers.js';

function setUp() {
  const dir = tempDir();
  const cloud = new FakeCloud();
  const protector = new FakeProtector(5);
  const make = () =>
    new PosService({
      dbFile: join(dir, 'pos.db'),
      backupDir: join(dir, 'backups'),
      keys: keyStore(dir, protector),
      cloud: new CloudClient(cloud.fetch),
    });
  return { cloud, make };
}

const priceOf = (pos: PosService, id: string) => pos.menu()?.products.find((p) => p.id === id)?.priceMinor;

describe('Offline menu cache', () => {
  it('downloads the menu when paired, in pages, and cannot sell before it has one', async () => {
    const { cloud, make } = setUp();
    cloud.pageSize = 2;
    const pos = make();
    expect(pos.menu()).toBeNull();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    const menu = pos.menu()!;
    expect(menu.currencyCode).toBe('LKR');
    expect(menu.categories.map((c) => c.name)).toEqual(['Rice', 'Drinks']);
    expect(menu.products.map((p) => p.name)).toEqual(['Fried rice', 'Biryani', 'Tea']);
    expect(menu.products.find((p) => p.id === 'p-tea')?.variants.map((v) => v.name)).toEqual(['Small', 'Large']);
    expect(menu.modifierGroups[0]?.modifiers.map((m) => m.name)).toEqual(['Egg']);
    expect(pos.state().canSell).toBe(true);
    pos.close();
  });

  it('loads the menu after a restart with the network unplugged', async () => {
    const { cloud, make } = setUp();
    let pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    pos.close();
    cloud.mode = 'offline';
    pos = make();
    expect(await pos.pullMenu()).toMatchObject({ ok: false });
    expect(pos.menu()?.products).toHaveLength(3);
    expect(pos.state().canSell).toBe(true);
    pos.close();
  });

  it('picks up price changes, branch prices and archived items on the next pull', async () => {
    const { cloud, make } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    expect(priceOf(pos, 'p-biryani')).toBe(180000);

    cloud.change({
      entity: 'product',
      row: {
        ...PRODUCT_BASE,
        id: 'p-biryani',
        categoryId: 'cat-rice',
        name: 'Biryani',
        priceMinor: 195000,
        sortOrder: 1,
      },
    });
    cloud.change({
      entity: 'branch_product',
      row: {
        id: 'bp-1',
        branchId: 'branch000001',
        productId: 'p-fried-rice',
        variantKey: '-',
        priceMinor: 99000,
        available: true,
      },
    });
    cloud.change({
      entity: 'branch_product',
      row: {
        id: 'bp-2',
        branchId: 'other-branch',
        productId: 'p-tea',
        variantKey: '-',
        priceMinor: null,
        available: false,
      },
    });
    cloud.change({
      entity: 'product_variant',
      row: {
        id: 'v-tea-large',
        productId: 'p-tea',
        name: 'Large',
        priceMinor: 35000,
        sortOrder: 1,
        archivedAt: '2026-12-04T10:00:00Z',
      },
    });
    const before = cloud.calls.length;
    expect(await pos.pullMenu()).toEqual({ ok: true });
    expect(cloud.calls.length - before).toBe(4); // menu delta, promotions, vouchers and shared customer refresh

    expect(priceOf(pos, 'p-biryani')).toBe(195000);
    expect(priceOf(pos, 'p-fried-rice')).toBe(99000); // this branch's own price
    const tea = pos.menu()!.products.find((p) => p.id === 'p-tea')!; // other branch's "not sold" ignored
    expect(tea.variants.map((v) => v.name)).toEqual(['Small']);

    cloud.change({
      entity: 'menu_category',
      row: {
        id: 'cat-drinks',
        name: 'Drinks',
        sortOrder: 1,
        color: null,
        archivedAt: '2026-12-04T11:00:00Z',
      },
    });
    await pos.pullMenu();
    expect(pos.menu()!.products.map((p) => p.name)).toEqual(['Fried rice', 'Biryani']);
    pos.close();
  });

  it('builds type and portion rows for the till, and still reads rows pulled before options existed', async () => {
    const { cloud, make } = setUp();
    const pos = make();
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    // The test cloud's rows have no option fields at all, like a till updated from v0.2.0.
    expect(pos.menu()!.products.find((p) => p.id === 'p-tea')!.options).toEqual([]);

    cloud.change({
      entity: 'product',
      row: {
        ...PRODUCT_BASE,
        id: 'p-kottu',
        categoryId: 'cat-rice',
        name: 'Kottu',
        priceMinor: 0,
        sortOrder: 3,
        option1Name: 'Type',
        option2Name: 'Portion',
      },
    });
    const v = (id: string, option1: string, option2: string, priceMinor: number, sortOrder: number) =>
      cloud.change({
        entity: 'product_variant',
        row: {
          id,
          productId: 'p-kottu',
          name: `${option1} · ${option2}`,
          priceMinor,
          sortOrder,
          option1,
          option2,
          archivedAt: null,
        },
      });
    v('v-cn', 'Chicken', 'Normal', 90000, 0);
    v('v-cf', 'Chicken', 'Full', 145000, 1);
    v('v-en', 'Egg', 'Normal', 70000, 2);
    v('v-ef', 'Egg', 'Full', 115000, 3);
    // This branch does not sell Egg Full, and charges its own price for Chicken Full.
    cloud.change({
      entity: 'branch_product',
      row: {
        id: 'bp-ef',
        branchId: 'branch000001',
        productId: 'p-kottu',
        variantKey: 'v-ef',
        priceMinor: null,
        available: false,
      },
    });
    cloud.change({
      entity: 'branch_product',
      row: {
        id: 'bp-cf',
        branchId: 'branch000001',
        productId: 'p-kottu',
        variantKey: 'v-cf',
        priceMinor: 150000,
        available: true,
      },
    });
    await pos.pullMenu();

    const kottu = pos.menu()!.products.find((p) => p.id === 'p-kottu')!;
    expect(kottu.options).toEqual([
      { name: 'Type', values: ['Chicken', 'Egg'] },
      { name: 'Portion', values: ['Normal', 'Full'] },
    ]);
    expect(findVariant(kottu, ['Chicken', 'Full'])?.priceMinor).toBe(150000);
    expect(findVariant(kottu, ['Egg', 'Normal'])?.id).toBe('v-en');
    expect(findVariant(kottu, ['Egg', 'Full'])).toBeNull();
    pos.close();
  });

  it('keeps customer lookup available offline and shares registered customers with another till', async () => {
    const { cloud, make } = setUp();
    const first = make();
    await first.pair('https://api.dineflow.example.com', 'ABCD2345');
    await first.pin.signIn('staff0000001', '2580');

    cloud.mode = 'offline';
    await first.saveCustomer({
      name: 'Saman Perera',
      phone: '+94 77 123 4567',
      deliveryAddress: '5 Lake Road',
    });
    expect(first.searchCustomers('077 123')).toMatchObject([{ name: 'Saman Perera', phoneNormalized: '0771234567' }]);

    cloud.mode = 'ok';
    await first.pullMenu();
    first.close();

    const secondDir = tempDir();
    const second = new PosService({
      dbFile: join(secondDir, 'pos.db'),
      backupDir: join(secondDir, 'backups'),
      keys: keyStore(secondDir, new FakeProtector(9)),
      cloud: new CloudClient(cloud.fetch),
    });
    await second.pair('https://api.dineflow.example.com', 'ABCD2345');
    await second.pin.signIn('staff0000001', '2580');

    expect(second.searchCustomers('0094 77 123 4567')).toMatchObject([
      {
        name: 'Saman Perera',
        phoneNormalized: '0771234567',
        deliveryAddress: '5 Lake Road',
      },
    ]);
    second.close();
  });

  it('stops selling if the cloud uses tax rules this POS version does not have', async () => {
    const { cloud, make } = setUp();
    const pos = make();
    cloud.taxPackVersion = 'lk-2027.04.1';
    await pos.pair('https://api.dineflow.example.com', 'ABCD2345');
    expect(pos.state().blocks).toEqual(['TAX_RULES_OUT_OF_DATE']);
    pos.close();
  });

  it('pulls often enough that a price change reaches the till within a minute', () => {
    expect(MENU_PULL_INTERVAL_MS).toBeLessThanOrEqual(30_000);
  });
});
