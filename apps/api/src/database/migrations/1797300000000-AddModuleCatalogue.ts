import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Expansion plan, Phase 1: the module catalogue (plan sections 3 to 5).
 *
 * - Adds every non-voucher feature key to "feature" (the voucher keys came
 *   with AddFeatureEntitlements1797200000000).
 * - Maps them to the plans: STARTER = Starter, BUSINESS = Professional,
 *   CHAIN = Enterprise. Basic stock and recipes move into Starter.
 * - Shows the plans as "Starter", "Professional" and "Enterprise" (codes stay,
 *   subscriptions point at them). Names and the "what is included" lines are
 *   only changed while they still hold the values first installed, so an
 *   admin's own wording is kept.
 * - Gives existing restaurants a free GRANT for gated features they already
 *   use (today: loyalty bonus rules), so nobody loses anything.
 *
 * The feature key check needs a dot, so single-word modules from the plan get
 * ".basic" (waiter.basic, kiosk.basic ...). Keys are never renamed later.
 * Add-on prices stay empty (price on request): set them in Platform > Features.
 * Runs after the entitlement tables exist (timestamp after 1797200000000).
 */
export class AddModuleCatalogue1797300000000 implements MigrationInterface {
  name = 'AddModuleCatalogue1797300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`INSERT INTO "feature" ("key", "name", "description", "category", "addonAvailable", "trialDays", "limitKeys", "sortOrder") VALUES
      ('pos.core', 'Point of sale', 'Take orders and payments on the till, print receipts, open and close shifts.', 'Core', false, 0, '[]', 10),
      ('pos.offline', 'Offline selling', 'Keep selling with no internet; the till sends everything when it is back online.', 'Core', false, 0, '[]', 11),
      ('menu.basic', 'Menu', 'Categories, products, modifiers and prices for every branch.', 'Core', false, 0, '[]', 12),
      ('reports.basic', 'Sales reports', 'Daily sales, payments, products and shift reports.', 'Core', false, 0, '[]', 13),
      ('tax.documents', 'Tax invoices', 'VAT invoices and credit notes in the Sri Lanka format. Not IRD-approved software.', 'Core', false, 0, '[]', 14),
      ('tax.ramis', 'RAMIS integration', 'Send tax documents to the IRD RAMIS system, only once the IRD gives API access.', 'Core', true, 0, '[]', 15),
      ('kds.basic', 'Kitchen screen', 'Show orders in the kitchen on a till in kitchen mode.', 'Kitchen', false, 0, '[]', 20),
      ('kds.multi_device', 'Kitchen display on many screens', 'Several kitchen screens and stations that see every till''s orders.', 'Kitchen', true, 14, '["maxScreens"]', 21),
      ('kds.analytics', 'Kitchen timing reports', 'Preparation times, late orders and station load.', 'Kitchen', true, 14, '[]', 22),
      ('inventory.basic', 'Stock', 'Stock items, counts, receiving and low-stock alerts.', 'Stock and purchasing', false, 0, '[]', 30),
      ('inventory.advanced', 'Advanced stock', 'Transfers between branches, batches, expiry dates and stock valuation.', 'Stock and purchasing', true, 14, '[]', 31),
      ('recipes.basic', 'Recipes', 'Recipes that take ingredients out of stock as dishes are sold.', 'Stock and purchasing', false, 0, '[]', 32),
      ('recipes.costing', 'Food cost', 'Dish cost, margin and food-cost percentage from recipes and purchase prices.', 'Stock and purchasing', true, 14, '[]', 33),
      ('purchasing.basic', 'Suppliers and purchasing', 'Suppliers, purchase orders, goods received and supplier balances.', 'Stock and purchasing', true, 14, '[]', 34),
      ('waste.analytics', 'Waste reports', 'Where food is wasted, why, and what it costs.', 'Stock and purchasing', true, 14, '[]', 35),
      ('crm.basic', 'Customers', 'Customer list, profiles, visit history and customer dashboard.', 'Customers and marketing', false, 0, '[]', 40),
      ('crm.advanced', 'Customer groups and export', 'Customer groups, suggestions and customer list export.', 'Customers and marketing', true, 14, '[]', 41),
      ('promotions.basic', 'Promotions', 'Discounts, happy hours, combos and coupons through the promotion engine.', 'Customers and marketing', false, 0, '[]', 42),
      ('promotions.personalised', 'Personal offers', 'Offers for chosen customer groups and offer suggestions.', 'Customers and marketing', true, 14, '[]', 43),
      ('loyalty.basic', 'Loyalty points', 'Customers earn points on every bill and use them as a discount.', 'Customers and marketing', false, 0, '[]', 44),
      ('loyalty.tiers', 'Loyalty tiers', 'Bronze, Silver, Gold style tiers with their own earn rates.', 'Customers and marketing', true, 14, '[]', 45),
      ('loyalty.advanced_rewards', 'Advanced loyalty', 'Bonus rules (double points, product bonus, birthday, first visit) and a rewards catalogue.', 'Customers and marketing', true, 14, '[]', 46),
      ('loyalty.voucher_conversion', 'Voucher balance to points', 'Turn the balance left on a gift voucher into loyalty points. Needs gift vouchers.', 'Customers and marketing', true, 14, '[]', 47),
      ('marketing.basic', 'Marketing campaigns', 'Campaigns to customer groups, with consent respected.', 'Customers and marketing', true, 14, '[]', 48),
      ('marketing.sms', 'SMS messages', 'Send campaigns and reminders by SMS (needs an SMS provider account).', 'Customers and marketing', true, 0, '["monthlySms"]', 49),
      ('marketing.whatsapp', 'WhatsApp messages', 'Send campaigns and receipts on WhatsApp (needs a WhatsApp business account).', 'Customers and marketing', true, 0, '["monthlyWhatsapp"]', 50),
      ('feedback.basic', 'Feedback and reviews', 'Customers rate their visit from a receipt QR code.', 'Customers and marketing', true, 14, '[]', 51),
      ('tables.basic', 'Tables', 'Floor plan, table status, moving and splitting bills.', 'Service', true, 14, '[]', 60),
      ('reservations.basic', 'Reservations', 'Table bookings, walk-in waiting list and reminders.', 'Service', true, 14, '[]', 61),
      ('waiter.basic', 'Waiter app', 'Take orders at the table on a phone or tablet.', 'Service', true, 14, '["maxDevices"]', 62),
      ('kiosk.basic', 'Self-service kiosk', 'Customers order and pay on a kiosk screen.', 'Service', true, 0, '["maxKiosks"]', 63),
      ('online_ordering.basic', 'Online ordering', 'Your own online store for pickup and delivery orders.', 'Service', true, 0, '[]', 64),
      ('delivery.basic', 'Delivery management', 'Delivery zones, fees, drivers and delivery status.', 'Service', true, 14, '[]', 65),
      ('cash.basic', 'Cash drawer', 'Float, cash in and out, and counted cash at the end of a shift.', 'Money and people', false, 0, '[]', 70),
      ('finance.advanced', 'Petty cash and profit', 'Petty cash, bank reconciliation and a simple profit and loss.', 'Money and people', true, 14, '[]', 71),
      ('hr.basic', 'Staff', 'Staff members, roles and till PINs.', 'Money and people', false, 0, '[]', 72),
      ('hr.attendance', 'Attendance', 'Clock in and out on the till, hours worked.', 'Money and people', true, 14, '[]', 73),
      ('hr.rostering', 'Rosters', 'Weekly rosters and shift planning.', 'Money and people', true, 14, '[]', 74),
      ('accounting.integration', 'Accounting integration', 'Send daily sales and purchases to your accounting software.', 'Money and people', true, 14, '[]', 75),
      ('multi_branch.basic', 'Multi-branch', 'Run many branches with one menu, prices per branch and group reports.', 'Business', false, 0, '[]', 80),
      ('multi_branch.regions', 'Regions', 'Group branches into regions with their own managers and reports.', 'Business', true, 14, '[]', 81),
      ('analytics.advanced', 'Advanced reports', 'Compare periods and branches, product mix and hourly sales.', 'Business', true, 14, '[]', 82),
      ('analytics.forecasting', 'Forecasting', 'Expected sales and stock needs for the coming days.', 'Business', true, 14, '[]', 83),
      ('menu_engineering.basic', 'Menu engineering', 'Which dishes earn the most and sell the most, and what to change.', 'Business', true, 14, '[]', 84),
      ('audit.advanced', 'Advanced access and audit', 'Approvals, alerts and device history on top of the audit log.', 'Business', true, 14, '[]', 85),
      ('franchise.basic', 'Franchise management', 'Franchisees, royalties and central menus.', 'Business', true, 0, '["maxFranchisees"]', 86),
      ('meal_plans.basic', 'Meal subscriptions', 'Prepaid meal plans for customers and companies.', 'Business', true, 14, '[]', 87),
      ('catering.basic', 'Catering', 'Catering quotes, events and production lists.', 'Business', true, 14, '[]', 88),
      ('ai_assistant.basic', 'AI business assistant', 'Ask questions about your sales and stock in plain words.', 'Business', true, 0, '["monthlyQuestions"]', 89),
      ('market_insights.basic', 'Market insights', 'How your area and cuisine are doing (not offered yet).', 'Business', false, 0, '[]', 90)
      ON CONFLICT ("key") DO NOTHING`);

    // Which plan gives which feature (plan section 4). Limits empty = no limit.
    const starter = [
      'pos.core', 'pos.offline', 'menu.basic', 'reports.basic', 'kds.basic', 'tax.documents',
      'inventory.basic', 'recipes.basic', 'cash.basic', 'hr.basic', 'promotions.basic', 'crm.basic', 'loyalty.basic',
    ];
    const professional = [
      ...starter,
      'kds.multi_device', 'tables.basic', 'crm.advanced', 'promotions.personalised', 'loyalty.tiers',
      'purchasing.basic', 'reservations.basic', 'recipes.costing', 'analytics.advanced', 'waiter.basic', 'multi_branch.basic',
    ];
    const enterprise = [
      ...professional,
      'multi_branch.regions', 'inventory.advanced', 'loyalty.advanced_rewards', 'loyalty.voucher_conversion',
      'hr.attendance', 'hr.rostering', 'finance.advanced', 'audit.advanced', 'analytics.forecasting', 'kds.analytics',
    ];
    const rows = [
      ...starter.map((k) => ['STARTER', k]),
      ...professional.map((k) => ['BUSINESS', k]),
      ...enterprise.map((k) => ['CHAIN', k]),
    ];
    const values = rows.map((_, i) => `($${i * 2 + 1}, $${i * 2 + 2})`).join(', ');
    await q.query(
      `INSERT INTO "plan_feature" ("id", "planId", "featureKey", "limits")
         SELECT substr(md5(random()::text || p.id || f.key), 1, 12), p.id, f.key, '{}'::jsonb
           FROM "plan" p JOIN (VALUES ${values}) AS f(code, key) ON f.code = p.code
       ON CONFLICT ("planId", "featureKey") DO NOTHING`,
      rows.flat(),
    );

    // Names shown to customers (codes unchanged).
    await q.query(`UPDATE "plan" SET "name" = 'Professional' WHERE "code" = 'BUSINESS' AND "name" = 'Business'`);
    await q.query(`UPDATE "plan" SET "name" = 'Enterprise' WHERE "code" = 'CHAIN' AND "name" = 'Chain'`);
    await q.query(
      `UPDATE "plan" SET "features" = $1::jsonb WHERE "code" = 'STARTER' AND "features" = '["Orders and kitchen screen", "Receipts", "1 branch, 2 tills"]'::jsonb`,
      [JSON.stringify(['Orders, kitchen screen and receipts', 'Stock, recipes and cash drawer', 'Customers, loyalty points and promotions', '1 branch, 2 tills'])],
    );
    await q.query(
      `UPDATE "plan" SET "features" = $1::jsonb WHERE "code" = 'BUSINESS' AND "features" = '["Everything in Starter", "Stock and reports", "Tax invoices", "Up to 3 branches, 10 tills"]'::jsonb`,
      [JSON.stringify(['Everything in Starter', 'Tables, reservations and waiter app', 'Gift and discount vouchers, loyalty tiers', 'Suppliers, food cost and advanced reports', 'Up to 3 branches, 10 tills'])],
    );
    await q.query(
      `UPDATE "plan" SET "features" = $1::jsonb WHERE "code" = 'CHAIN' AND "features" = '["Everything in Business", "No branch or till limit", "Priority support"]'::jsonb`,
      [JSON.stringify(['Everything in Professional', 'Corporate and bulk vouchers, advanced loyalty', 'Regions, stock transfers, attendance and rosters', 'No branch or till limit', 'Priority support'])],
    );

    // Nobody loses what they use: restaurants that already have loyalty bonus
    // rules but whose plan lacks the feature get it free, with no end date.
    await q.query(`INSERT INTO "tenant_feature" ("id", "tenantId", "featureKey", "status", "source", "startsAt", "endsAt", "note")
      SELECT substr(md5(random()::text || r."tenantId"), 1, 12), r."tenantId", 'loyalty.advanced_rewards', 'ACTIVE', 'GRANT', now(), NULL, 'Kept from before modules were introduced'
        FROM (SELECT DISTINCT "tenantId" FROM "loyalty_rule") r
       WHERE NOT EXISTS (
               SELECT 1 FROM "subscription" s JOIN "plan_feature" pf ON pf."planId" = s."planId" AND pf."featureKey" = 'loyalty.advanced_rewards'
                WHERE s."tenantId" = r."tenantId")
      ON CONFLICT ("tenantId", "featureKey") DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    const keys = `SELECT "key" FROM "feature" WHERE "key" NOT LIKE 'voucher.%'`;
    await q.query(`DELETE FROM "tenant_feature" WHERE "featureKey" IN (${keys}) AND "source" = 'GRANT' AND "note" = 'Kept from before modules were introduced'`);
    await q.query(`DELETE FROM "plan_feature" WHERE "featureKey" IN (${keys})`);
    await q.query(`DELETE FROM "feature" f WHERE f."key" NOT LIKE 'voucher.%'
                     AND NOT EXISTS (SELECT 1 FROM "tenant_feature" t WHERE t."featureKey" = f."key")
                     AND NOT EXISTS (SELECT 1 FROM "feature_request" r WHERE r."featureKey" = f."key")`);
    await q.query(`UPDATE "plan" SET "name" = 'Business' WHERE "code" = 'BUSINESS' AND "name" = 'Professional'`);
    await q.query(`UPDATE "plan" SET "name" = 'Chain' WHERE "code" = 'CHAIN' AND "name" = 'Enterprise'`);
  }
}
