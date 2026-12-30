import { InitialSchema1796411306758 } from './1796411306758-InitialSchema.js';
import { AddCatalog1796412154649 } from './1796412154649-AddCatalog.js';
import { AddMenuSync1796413620799 } from './1796413620799-AddMenuSync.js';
import { AddOrderSync1796415035104 } from './1796415035104-AddOrderSync.js';
import { AddPaymentsAndShifts1796415636562 } from './1796415636562-AddPaymentsAndShifts.js';
import { AddTaxDocuments1796417584165 } from './1796417584165-AddTaxDocuments.js';
import { AddStock1796418541179 } from './1796418541179-AddStock.js';
import { AddPlatformSubscriptions1796879354084 } from './1796879354084-AddPlatformSubscriptions.js';
import { AddPlatformInvoicesUpdatesBackups1796883248647 } from './1796883248647-AddPlatformInvoicesUpdatesBackups.js';
import { AddMenuOptions1796890000000 } from './1796890000000-AddMenuOptions.js';
import { AddCustomers1796950000000 } from './1796950000000-AddCustomers.js';
import { AddProductImage1796960000000 } from './1796960000000-AddProductImage.js';
import { AddMenuOptionPresets1796970000000 } from './1796970000000-AddMenuOptionPresets.js';
import { AddCustomerProfiles1796980000000 } from './1796980000000-AddCustomerProfiles.js';
import { AddPromotions1796990000000 } from './1796990000000-AddPromotions.js';
import { AddCustomerIntelligence1797000000000 } from './1797000000000-AddCustomerIntelligence.js';
import { AddLoyaltyAndCoupons1797010000000 } from './1797010000000-AddLoyaltyAndCoupons.js';
import { AlignCustomerSchemaNames1797020000000 } from './1797020000000-AlignCustomerSchemaNames.js';
import { AddLoyaltyRulesAndExpiry1797030000000 } from './1797030000000-AddLoyaltyRulesAndExpiry.js';
import { AddPosReleaseRollout1797100000000 } from './1797100000000-AddPosReleaseRollout.js';
import { AddFeatureEntitlements1797200000000 } from './1797200000000-AddFeatureEntitlements.js';
import { AddVouchersAndCorporate1797210000000 } from './1797210000000-AddVouchersAndCorporate.js';
import { AddVoucherTillSales1797220000000 } from './1797220000000-AddVoucherTillSales.js';
import { AddModuleCatalogue1797300000000 } from './1797300000000-AddModuleCatalogue.js';
import { AddLoyaltyAdjustmentApprovals1797310000000 } from './1797310000000-AddLoyaltyAdjustmentApprovals.js';
import { AddLoyaltyRewards1797320000000 } from './1797320000000-AddLoyaltyRewards.js';
import { AddPromotionLoyaltyTiers1797330000000 } from './1797330000000-AddPromotionLoyaltyTiers.js';
import { AddVoucherToPoints1797340000000 } from './1797340000000-AddVoucherToPoints.js';
import { AddKitchenStations1797350000000 } from './1797350000000-AddKitchenStations.js';
import { AddFloorPlansAndTables1797360000000 } from './1797360000000-AddFloorPlansAndTables.js';
import { AddReservations1797370000000 } from './1797370000000-AddReservations.js';
import { AddPurchasing1797380000000 } from './1797380000000-AddPurchasing.js';
import { AddStockTransfers1797390000000 } from './1797390000000-AddStockTransfers.js';
import { AddKitchenRelay1797400000000 } from './1797400000000-AddKitchenRelay.js';
import { AddStaffTime1797410000000 } from './1797410000000-AddStaffTime.js';
import { AddFinance1797420000000 } from './1797420000000-AddFinance.js';
import { AddOrdering1797430000000 } from './1797430000000-AddOrdering.js';
import { LeaveRequests1797440000000 } from './1797440000000-LeaveRequests.js';
import { RegionsAndFeedback1797450000000 } from './1797450000000-RegionsAndFeedback.js';
import { MarketingCampaigns1797460000000 } from './1797460000000-MarketingCampaigns.js';
import { AccountMapping1797470000000 } from './1797470000000-AccountMapping.js';
import { MealPlansAndCatering1797480000000 } from './1797480000000-MealPlansAndCatering.js';
import { FranchiseAndRoyalties1797490000000 } from './1797490000000-FranchiseAndRoyalties.js';
import { AdvancedStock1797500000000 } from './1797500000000-AdvancedStock.js';
import { StaffPolicyAndMeals1797510000000 } from './1797510000000-StaffPolicyAndMeals.js';
import { CampaignSchedulingAndAutomations1797520000000 } from './1797520000000-CampaignSchedulingAndAutomations.js';
import { MealPlanRenewalAndCateringPackages1797530000000 } from './1797530000000-MealPlanRenewalAndCateringPackages.js';
import { OrderingAccountsScheduledVouchers1797540000000 } from './1797540000000-OrderingAccountsScheduledVouchers.js';
import { FranchiseCentralMenu1797550000000 } from './1797550000000-FranchiseCentralMenu.js';
import { DeviceOrderClientRef1797560000000 } from './1797560000000-DeviceOrderClientRef.js';
import { MarketInsights1797570000000 } from './1797570000000-MarketInsights.js';
import { TerminalStaffPinLockouts1797580000000 } from './1797580000000-TerminalStaffPinLockouts.js';
import { AddPayHereSubscriptions1797590000000 } from './1797590000000-AddPayHereSubscriptions.js';
import { AddServiceCharge1797600000000 } from './1797600000000-AddServiceCharge.js';
import { AddCustomerDisplay1797610000000 } from './1797610000000-AddCustomerDisplay.js';

/**
 * Every migration, oldest first. When you generate a migration, add it here.
 * (Listing them explicitly works in both the Nest build and the TypeORM CLI,
 * with no file-glob differences between Windows and Linux.)
 */
export const MIGRATIONS = [
  InitialSchema1796411306758,
  AddCatalog1796412154649,
  AddMenuSync1796413620799,
  AddOrderSync1796415035104,
  AddPaymentsAndShifts1796415636562,
  AddTaxDocuments1796417584165,
  AddStock1796418541179,
  AddPlatformSubscriptions1796879354084,
  AddPlatformInvoicesUpdatesBackups1796883248647,
  AddMenuOptions1796890000000,
  AddCustomers1796950000000,
  AddProductImage1796960000000,
  AddMenuOptionPresets1796970000000,
  AddCustomerProfiles1796980000000,
  AddPromotions1796990000000,
  AddCustomerIntelligence1797000000000,
  AddLoyaltyAndCoupons1797010000000,
  AlignCustomerSchemaNames1797020000000,
  AddLoyaltyRulesAndExpiry1797030000000,
  AddPosReleaseRollout1797100000000,
  AddFeatureEntitlements1797200000000,
  AddVouchersAndCorporate1797210000000,
  AddVoucherTillSales1797220000000,
  AddModuleCatalogue1797300000000,
  AddLoyaltyAdjustmentApprovals1797310000000,
  AddLoyaltyRewards1797320000000,
  AddPromotionLoyaltyTiers1797330000000,
  AddVoucherToPoints1797340000000,
  AddKitchenStations1797350000000,
  AddFloorPlansAndTables1797360000000,
  AddReservations1797370000000,
  AddPurchasing1797380000000,
  AddStockTransfers1797390000000,
  AddKitchenRelay1797400000000,
  AddStaffTime1797410000000,
  AddFinance1797420000000,
  AddOrdering1797430000000,
  LeaveRequests1797440000000,
  RegionsAndFeedback1797450000000,
  MarketingCampaigns1797460000000,
  AccountMapping1797470000000,
  MealPlansAndCatering1797480000000,
  FranchiseAndRoyalties1797490000000,
  AdvancedStock1797500000000,
  StaffPolicyAndMeals1797510000000,
  CampaignSchedulingAndAutomations1797520000000,
  MealPlanRenewalAndCateringPackages1797530000000,
  OrderingAccountsScheduledVouchers1797540000000,
  FranchiseCentralMenu1797550000000,
  DeviceOrderClientRef1797560000000,
  MarketInsights1797570000000,
  TerminalStaffPinLockouts1797580000000,
  AddPayHereSubscriptions1797590000000,
  AddServiceCharge1797600000000,
  AddCustomerDisplay1797610000000,
];
