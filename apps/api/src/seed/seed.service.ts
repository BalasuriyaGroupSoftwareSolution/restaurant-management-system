import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import type { EntityManager } from 'typeorm';
import {
  OrderChannel,
  OrderStatus,
  StaffRole,
  TenantStatus,
  TerminalStatus,
  orderTaxInput,
  type PosOrder,
} from '@dineflow/shared-types';
import { calculateOrder, type OrderInput } from '@dineflow/tax-core';
import { SRI_LANKA_PACK } from '@dineflow/tax-country-lk';
import { randomUUID } from 'node:crypto';
import { ENV_KEYS } from '../config/env.keys.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { AccountStatus } from '../user-domain/user/enums/account-status.enum.js';
import { AuthProvider } from '../auth/enums/auth-provider.enum.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { StaffMemberEntity } from '../tenancy/entities/staff-member.entity.js';
import { TaxProfileEntity } from '../tenancy/entities/tax-profile.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import {
  SalesOrderEntity,
  TaxCheck,
} from '../sync/entities/sales-order.entity.js';
import { SeedOptions } from './seed-options.interface.js';
import { buildEmail, buildPassword } from './seed.utils.js';

@Injectable()
export class SeedService {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cryptoService: CryptoService,
    private readonly configService: ConfigService,
  ) {}

  private validateEnvironment(environment?: string): void {
    const nodeEnv = this.configService?.get<string>(ENV_KEYS.NODE_ENV);
    if (nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
      throw new Error(
        'FATAL: Seeding is blocked because NODE_ENV is set to production.',
      );
    }
    if (environment === 'production') {
      throw new Error('FATAL: Seeding is blocked for production environment.');
    }
    if (environment && environment !== 'dev' && environment !== 'staging') {
      throw new Error('Invalid seeding environment. Use dev or staging.');
    }
  }

  async dropSchema(): Promise<void> {
    this.validateEnvironment();
    this.logger.log('Dropping existing database schema...');
    await this.dataSource.dropDatabase();
    this.logger.log('Re-creating the schema from migrations...');
    await this.dataSource.runMigrations();
  }

  async run(options: SeedOptions): Promise<{
    adminUser: UserEntity;
    regularUser: UserEntity;
    sampleUsers: UserEntity[];
    sampleRestaurant: TenantEntity;
    sampleMenuItems: ProductEntity[];
    sampleOrders: SalesOrderEntity[];
  }> {
    this.validateEnvironment(options.environment);
    this.logger.log(
      `Starting database seed in ${options.environment} environment...`,
    );

    await this.dropSchema();

    return await this.dataSource.transaction(async (manager) => {
      this.logger.log('Seeding initial users...');
      const userRepo = manager.getRepository(UserEntity);

      // 1. Seed Admin User
      const adminUser = new UserEntity();
      adminUser.firstName = 'Admin';
      adminUser.lastName = 'User';
      adminUser.email = options.adminEmail;
      adminUser.passwordHash = await this.cryptoService.hash(
        options.adminPassword,
      );
      adminUser.status = AccountStatus.Active;
      adminUser.authProvider = AuthProvider.Local;
      adminUser.resetTokenVersion = 1;
      adminUser.profilePicKey = null;

      await userRepo.save(adminUser);
      this.logger.log(`Admin user seeded: ${adminUser.email}`);

      // 2. Seed Regular User
      const regularEmail = buildEmail(options.environment, 'user');
      const regularPassword = buildPassword(options.environment, 'user');

      const regularUser = new UserEntity();
      regularUser.firstName = 'John';
      regularUser.lastName = 'Doe';
      regularUser.email = regularEmail;
      regularUser.passwordHash = await this.cryptoService.hash(regularPassword);
      regularUser.status = AccountStatus.Active;
      regularUser.authProvider = AuthProvider.Local;
      regularUser.resetTokenVersion = 1;
      regularUser.profilePicKey = null;

      await userRepo.save(regularUser);
      this.logger.log(`Regular user seeded: ${regularUser.email}`);

      const sampleUsers: UserEntity[] = [];
      const sampleUserCount = Number.isFinite(options.userCount)
        ? Math.max(0, Math.floor(options.userCount))
        : 0;

      if (options.includeSampleUsers) {
        for (let index = 1; index <= sampleUserCount; index += 1) {
          const sampleId = `sample${index}`;
          const sampleUser = new UserEntity();
          sampleUser.firstName = 'Sample';
          sampleUser.lastName = `User ${index}`;
          sampleUser.email = buildEmail(options.environment, sampleId);
          sampleUser.passwordHash = await this.cryptoService.hash(
            buildPassword(options.environment, sampleId),
          );
          sampleUser.status = AccountStatus.Active;
          sampleUser.authProvider = AuthProvider.Local;
          sampleUser.resetTokenVersion = 1;
          sampleUser.profilePicKey = null;

          await userRepo.save(sampleUser);
          sampleUsers.push(sampleUser);
          this.logger.log(`Sample user seeded: ${sampleUser.email}`);
        }
      }

      let sampleData: Awaited<ReturnType<typeof this.seedSampleRestaurant>>;
      if (options.environment === 'dev') {
        this.logger.log('Seeding development demo data...');
        sampleData = await this.seedSampleRestaurant(
          manager,
          regularUser,
          'DineFlow Demo Cafe',
          'dineflow-demo-cafe',
        );
      } else if (options.environment === 'staging') {
        this.logger.log('Seeding controlled staging data...');
        sampleData = await this.seedSampleRestaurant(
          manager,
          regularUser,
          'DineFlow Staging Cafe',
          'dineflow-staging-cafe',
        );
      } else {
        throw new Error('Invalid seeding environment. Use dev or staging.');
      }

      this.logger.log('Database seeding completed successfully.');
      return { adminUser, regularUser, sampleUsers, ...sampleData };
    });
  }

  private async seedSampleRestaurant(
    manager: EntityManager,
    owner: UserEntity,
    restaurantName: string,
    restaurantSlug: string,
  ): Promise<{
    sampleRestaurant: TenantEntity;
    sampleMenuItems: ProductEntity[];
    sampleOrders: SalesOrderEntity[];
  }> {
    const restaurant = new TenantEntity();
    restaurant.name = restaurantName;
    restaurant.slug = restaurantSlug;
    restaurant.countryCode = 'LK';
    restaurant.currencyCode = 'LKR';
    restaurant.timeZone = 'Asia/Colombo';
    restaurant.status = TenantStatus.ACTIVE;
    await manager.getRepository(TenantEntity).save(restaurant);

    const ownerMembership = new StaffMemberEntity();
    ownerMembership.tenantId = restaurant.id;
    ownerMembership.userId = owner.id;
    ownerMembership.displayName = `${owner.firstName} ${owner.lastName}`;
    ownerMembership.role = StaffRole.OWNER;
    ownerMembership.branchId = null;
    ownerMembership.pinHash = null;
    ownerMembership.pinUpdatedAt = null;
    ownerMembership.active = true;
    await manager.getRepository(StaffMemberEntity).save(ownerMembership);

    const taxProfile = new TaxProfileEntity();
    taxProfile.tenantId = restaurant.id;
    taxProfile.legalName = restaurantName;
    taxProfile.registeredAddress = '1 Demo Street, Colombo';
    taxProfile.tin = null;
    taxProfile.vatRegistered = false;
    taxProfile.vatNumber = null;
    taxProfile.vatRegistrationDate = null;
    await manager.getRepository(TaxProfileEntity).save(taxProfile);

    const branch = new BranchEntity();
    branch.tenantId = restaurant.id;
    branch.name = 'Main Branch';
    branch.code = 'MAIN';
    branch.invoiceSeriesCode = 'MAIN';
    branch.address = taxProfile.registeredAddress;
    branch.phone = null;
    branch.timeZone = null;
    branch.active = true;
    branch.taxProfileId = taxProfile.id;
    await manager.getRepository(BranchEntity).save(branch);

    const terminal = new TerminalEntity();
    terminal.tenantId = restaurant.id;
    terminal.branchId = branch.id;
    terminal.name = 'Main Till';
    terminal.code = 'T1';
    terminal.status = TerminalStatus.UNPAIRED;
    terminal.pairingCodeHash = null;
    terminal.pairingCodeExpiresAt = null;
    terminal.deviceSecretHash = null;
    terminal.deviceLabel = null;
    terminal.pairedAt = null;
    terminal.lastSeenAt = null;
    terminal.appVersion = null;
    terminal.deactivatedAt = null;
    terminal.deactivationReason = null;
    await manager.getRepository(TerminalEntity).save(terminal);

    const categoryRepo = manager.getRepository(MenuCategoryEntity);
    const mains = new MenuCategoryEntity();
    mains.tenantId = restaurant.id;
    mains.archivedAt = null;
    mains.name = 'Mains';
    mains.sortOrder = 0;
    mains.color = '#D97706';
    await categoryRepo.save(mains);

    const drinks = new MenuCategoryEntity();
    drinks.tenantId = restaurant.id;
    drinks.archivedAt = null;
    drinks.name = 'Drinks';
    drinks.sortOrder = 1;
    drinks.color = '#0F766E';
    await categoryRepo.save(drinks);

    const productRepo = manager.getRepository(ProductEntity);
    const productData = [
      {
        categoryId: mains.id,
        name: 'Chicken Kottu',
        description: 'Chopped roti with chicken and vegetables',
        sku: 'DEMO-001',
        unitCode: 'PLATE',
        priceMinor: 180000,
        kitchenStation: 'MAIN',
      },
      {
        categoryId: mains.id,
        name: 'Rice and Curry',
        description: 'Steamed rice with a selection of curries',
        sku: 'DEMO-002',
        unitCode: 'PLATE',
        priceMinor: 150000,
        kitchenStation: 'MAIN',
      },
      {
        categoryId: drinks.id,
        name: 'Ceylon Tea',
        description: 'Freshly brewed Ceylon tea',
        sku: 'DEMO-003',
        unitCode: 'CUP',
        priceMinor: 35000,
        kitchenStation: 'BAR',
      },
    ];
    const products: ProductEntity[] = [];
    for (const [index, data] of productData.entries()) {
      const product = new ProductEntity();
      product.tenantId = restaurant.id;
      product.archivedAt = null;
      product.categoryId = data.categoryId;
      product.name = data.name;
      product.description = data.description;
      product.sku = data.sku;
      product.barcode = null;
      product.taxCategory = 'STANDARD';
      product.priceMode = 'INCLUSIVE';
      product.unitCode = data.unitCode;
      product.priceMinor = data.priceMinor;
      product.sortOrder = index;
      product.kitchenStation = data.kitchenStation;
      await productRepo.save(product);
      products.push(product);
    }

    const now = new Date();
    const businessDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: restaurant.timeZone,
    }).format(now);
    const timestamp = now.toISOString();
    const orderRepo = manager.getRepository(SalesOrderEntity);
    const sampleOrders: SalesOrderEntity[] = [];

    for (const [index, product] of products.entries()) {
      const orderId = randomUUID();
      const lineId = randomUUID();
      const receiptNo = `${terminal.code}-${String(index + 1).padStart(6, '0')}`;
      const quantity = index === 1 ? 2 : 1;
      const snapshot: PosOrder = {
        id: orderId,
        receiptNo,
        status: OrderStatus.SentToKitchen,
        channel: OrderChannel.DineIn,
        tableLabel: `T${index + 1}`,
        guests: 2,
        customerName: `Sample Guest ${index + 1}`,
        customerPhone: null,
        deliveryAddress: null,
        note: null,
        orderDiscount: null,
        netMinor: 0,
        taxMinor: 0,
        totalMinor: 0,
        discountMinor: 0,
        taxBreakdown: [],
        packVersion: SRI_LANKA_PACK.version,
        businessDate,
        openedBy: ownerMembership.id,
        openedAt: timestamp,
        updatedAt: timestamp,
        version: 2,
        voidReason: null,
        lines: [
          {
            id: lineId,
            position: 1,
            productId: product.id,
            variantId: null,
            name: product.name,
            variantName: null,
            modifiers: [],
            quantity,
            unitPriceMinor: product.priceMinor,
            priceMode: product.priceMode,
            taxCategory: product.taxCategory,
            unitCode: product.unitCode,
            kitchenStation: product.kitchenStation,
            note: null,
            lineDiscountMinor: 0,
            taxMinor: 0,
            totalMinor: 0,
            sentAt: timestamp,
            voidedAt: null,
            voidReason: null,
          },
        ],
        payments: [],
        paidAt: null,
        shiftId: null,
        kitchenTickets: [
          {
            id: randomUUID(),
            station: product.kitchenStation ?? 'MAIN',
            number: index + 1,
            kind: 'NEW',
            status: 'NEW',
            lineIds: [lineId],
            createdAt: timestamp,
            startedAt: null,
            readyAt: null,
            doneAt: null,
          },
        ],
      };

      const totals = calculateOrder(
        SRI_LANKA_PACK,
        orderTaxInput(snapshot) as OrderInput,
      );
      const lineTotals = new Map(totals.lines.map((line) => [line.id, line]));
      snapshot.lines = snapshot.lines.map((line) => {
        const calculatedLine = lineTotals.get(line.id)!;
        return {
          ...line,
          taxMinor: calculatedLine.taxMinor,
          totalMinor: calculatedLine.totalMinor,
        };
      });
      snapshot.netMinor = totals.netMinor;
      snapshot.taxMinor = totals.taxMinor;
      snapshot.totalMinor = totals.totalMinor;
      snapshot.discountMinor = totals.discountMinor;
      snapshot.taxBreakdown = totals.breakdown;

      const order = new SalesOrderEntity();
      order.tenantId = restaurant.id;
      order.branchId = branch.id;
      order.terminalId = terminal.id;
      order.posOrderId = snapshot.id;
      order.receiptNo = snapshot.receiptNo;
      order.status = snapshot.status;
      order.channel = snapshot.channel;
      order.tableLabel = snapshot.tableLabel;
      order.customerName = snapshot.customerName;
      order.netMinor = snapshot.netMinor;
      order.taxMinor = snapshot.taxMinor;
      order.totalMinor = snapshot.totalMinor;
      order.discountMinor = snapshot.discountMinor;
      order.packVersion = snapshot.packVersion;
      order.businessDate = snapshot.businessDate;
      order.openedAt = now;
      order.paidAt = null;
      order.version = snapshot.version;
      order.snapshot = snapshot;
      order.taxCheck = TaxCheck.Ok;
      order.taxCheckDetail = null;
      await orderRepo.save(order);
      sampleOrders.push(order);
    }

    // Items with types and portions, the way Sri Lankan restaurants price rice and kottu.
    // Each combination is a variant with its own full price; the till shows Type
    // and Portion as two rows of big buttons. (No sample orders for these.)
    const optionItems = [
      {
        name: 'Fried Rice',
        description: 'Fried rice with vegetables',
        sku: 'DEMO-004',
        option1Name: 'Type',
        option2Name: 'Portion',
        portions: ['Normal', 'Full'],
        prices: { Chicken: [95000, 145000], Egg: [75000, 115000], Mix: [110000, 165000] } as Record<string, number[]>,
      },
      {
        name: 'Kottu',
        description: 'Chopped godamba roti with vegetables',
        sku: 'DEMO-005',
        option1Name: 'Type',
        option2Name: 'Portion',
        portions: ['1 portion', '2 portions', '4 portions'],
        prices: { Chicken: [120000, 230000, 440000], Egg: [90000, 170000, 330000], Cheese: [140000, 270000, 520000] } as Record<string, number[]>,
      },
    ];
    const variantRepo = manager.getRepository(ProductVariantEntity);
    for (const [index, data] of optionItems.entries()) {
      const product = new ProductEntity();
      product.tenantId = restaurant.id;
      product.archivedAt = null;
      product.categoryId = mains.id;
      product.name = data.name;
      product.description = data.description;
      product.sku = data.sku;
      product.barcode = null;
      product.taxCategory = 'STANDARD';
      product.priceMode = 'INCLUSIVE';
      product.unitCode = 'PLATE';
      // The till sells a variant's price; this is only the lowest one, for lists.
      product.priceMinor = Math.min(...Object.values(data.prices).flat());
      product.sortOrder = productData.length + index;
      product.kitchenStation = 'MAIN';
      product.option1Name = data.option1Name;
      product.option2Name = data.option2Name;
      await productRepo.save(product);
      let sortOrder = 0;
      for (const [type, prices] of Object.entries(data.prices)) {
        for (const [i, portion] of data.portions.entries()) {
          const variant = new ProductVariantEntity();
          variant.tenantId = restaurant.id;
          variant.archivedAt = null;
          variant.productId = product.id;
          variant.name = `${type} · ${portion}`;
          variant.option1 = type;
          variant.option2 = portion;
          variant.priceMinor = prices[i]!;
          variant.sortOrder = sortOrder++;
          await variantRepo.save(variant);
        }
      }
      products.push(product);
    }

    this.logger.log(`Sample restaurant seeded: ${restaurant.name}`);
    this.logger.log(`Sample menu items seeded: ${products.length}`);
    this.logger.log(`Sample orders seeded: ${sampleOrders.length}`);
    return {
      sampleRestaurant: restaurant,
      sampleMenuItems: products,
      sampleOrders,
    };
  }
}
