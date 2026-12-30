import { TillShiftEntity } from '../sync/entities/till-shift.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { SyncEventEntity } from '../sync/entities/sync-event.entity.js';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { MediaAssetEntity } from '../media/entities/media-asset.entity.js';
import {
  BranchEntity,
  CustomerEntity,
  RolePermissionsEntity,
  StaffMemberEntity,
  TaxProfileEntity,
  TenantEntity,
  TerminalEntity,
} from '../tenancy/entities/index.js';
import { CATALOG_ENTITIES } from '../catalog/entities/index.js';
import { TAX_DOCUMENT_ENTITIES } from '../tax-documents/entities/index.js';
import { BACK_OFFICE_ENTITIES } from '../back-office/entities/index.js';
import { PLATFORM_ENTITIES } from '../platform/entities/index.js';
import { AuditLogEntity } from '../audit/audit-log.entity.js';
import { PROMOTION_ENTITIES } from '../promotions/entities/index.js';
import { CUSTOMER_INTELLIGENCE_ENTITIES } from '../customers/entities/index.js';
import { LOYALTY_ENTITIES } from '../loyalty/entities/loyalty.entities.js';
import { ENTITLEMENT_ENTITIES } from '../entitlements/entities/entitlement.entities.js';
import { VOUCHER_ENTITIES } from '../vouchers/entities/voucher.entities.js';
import { KITCHEN_ENTITIES } from '../kitchen/kitchen.entities.js';
import { KITCHEN_RELAY_ENTITIES } from '../kitchen/kitchen-relay.entities.js';
import { CustomerDisplayEntity } from '../customer-display/customer-display.entity.js';
import { STAFF_TIME_ENTITIES } from '../staff-time/staff-time.entities.js';
import { FINANCE_ENTITIES } from '../finance/finance.entities.js';
import { ORDERING_ENTITIES } from '../ordering/ordering.entities.js';
import { INSIGHT_ENTITIES } from '../insight/insight.entities.js';
import { FEEDBACK_ENTITIES } from '../feedback/feedback.entities.js';
import { MARKETING_ENTITIES } from '../marketing/marketing.entities.js';
import { ACCOUNTING_ENTITIES } from '../accounting/accounting.entities.js';
import { MEAL_PLAN_ENTITIES } from '../meal-plans/meal-plans.entities.js';
import { CATERING_ENTITIES } from '../catering/catering.entities.js';
import { FRANCHISE_ENTITIES } from '../franchise/franchise.entities.js';
import { MARKET_INSIGHT_ENTITIES } from '../market-insight/market-insight.entities.js';
import { STOCK_ADVANCED_ENTITIES } from '../stock-advanced/stock-advanced.entities.js';
import { TABLE_ENTITIES } from '../tables/tables.entities.js';
import { RESERVATION_ENTITIES } from '../reservations/reservations.entities.js';
import { PURCHASING_ENTITIES } from '../purchasing/purchasing.entities.js';
import { StockTransferEntity } from '../stock-insight/stock-transfer.entity.js';

/** Every TypeORM entity. Add new entities here so the app and the migration CLI both see them. */
export const ENTITIES = [
  UserEntity,
  MediaAssetEntity,
  TenantEntity,
  TaxProfileEntity,
  BranchEntity,
  CustomerEntity,
  TerminalEntity,
  StaffMemberEntity,
  RolePermissionsEntity,
  ...CATALOG_ENTITIES,
  SalesOrderEntity,
  SyncEventEntity,
  TillShiftEntity,
  ...TAX_DOCUMENT_ENTITIES,
  ...BACK_OFFICE_ENTITIES,
  ...PLATFORM_ENTITIES,
  AuditLogEntity,
  ...PROMOTION_ENTITIES,
  ...CUSTOMER_INTELLIGENCE_ENTITIES,
  ...LOYALTY_ENTITIES,
  ...ENTITLEMENT_ENTITIES,
  ...VOUCHER_ENTITIES,
  ...KITCHEN_ENTITIES,
  ...KITCHEN_RELAY_ENTITIES,
  CustomerDisplayEntity,
  ...STAFF_TIME_ENTITIES,
  ...FINANCE_ENTITIES,
  ...ORDERING_ENTITIES,
  ...INSIGHT_ENTITIES,
  ...FEEDBACK_ENTITIES,
  ...MARKETING_ENTITIES,
  ...ACCOUNTING_ENTITIES,
  ...MEAL_PLAN_ENTITIES,
  ...CATERING_ENTITIES,
  ...FRANCHISE_ENTITIES,
  ...MARKET_INSIGHT_ENTITIES,
  ...STOCK_ADVANCED_ENTITIES,
  ...TABLE_ENTITIES,
  ...RESERVATION_ENTITIES,
  ...PURCHASING_ENTITIES,
  StockTransferEntity,
];
