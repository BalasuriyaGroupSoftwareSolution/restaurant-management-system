import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from '../../../ProtectedRoute';
import { Dashboard } from '../Dashboard/Dashboard';
import { Settings } from '../Settings/Settings';
import { MenuPage } from '../Menu/MenuPage';
import { OrdersPage } from '../Orders/OrdersPage';
import { TaxDocumentsPage } from '../TaxDocuments/TaxDocumentsPage';
import { ReportsPage } from '../BackOffice/ReportsPage';
import { KitchenPage } from '../Kitchen/KitchenPage';
import { PurchasingPage } from '../Purchasing/PurchasingPage';
import { StaffTimePage } from '../StaffTime/StaffTimePage';
import { FinancePage } from '../Finance/FinancePage';
import { OnlineOrdersPage } from '../OnlineOrders/OnlineOrdersPage';
import { DeliveryPage } from '../Delivery/DeliveryPage';
import { AnalyticsPage } from '../Insight/AnalyticsPage';
import { FeedbackPage } from '../Insight/FeedbackPage';
import { MarketingPage } from '../Marketing/MarketingPage';
import { MealPlansPage } from '../MealPlans/MealPlansPage';
import { CateringPage } from '../Catering/CateringPage';
import { FranchisePage } from '../Franchise/FranchisePage';
import { MarketPage } from '../Market/MarketPage';
import { AssistantPage } from '../Assistant/AssistantPage';
import { FoodCostPage } from '../Purchasing/FoodCostPage';
import { TablesPage } from '../Tables/TablesPage';
import { ReservationsPage } from '../Reservations/ReservationsPage';
import { StockPage } from '../BackOffice/StockPage';
import { TillsPage } from '../BackOffice/TillsPage';
import { SetupPage } from '../BackOffice/SetupPage';
import { StaffPage } from '../BackOffice/StaffPage';
import { RolesPage } from '../Roles/RolesPage';
import { BillingPage } from '../Billing/BillingPage';
import { ModulesPage } from '../Modules/ModulesPage';
import { PlatformFeaturesPage } from '../Modules/PlatformFeaturesPage';
import { PlatformFeatureRequestsPage } from '../Modules/PlatformFeatureRequestsPage';
import { CustomerDashboardPage } from '../Customers/CustomerDashboardPage';
import { CustomerListPage } from '../Customers/CustomerListPage';
import { CustomerProfilePage } from '../Customers/CustomerProfilePage';
import { CustomerSegmentsPage } from '../Customers/CustomerSegmentsPage';
import { PromotionDashboardPage } from '../Promotions/PromotionDashboardPage';
import { PromotionListPage } from '../Promotions/PromotionListPage';
import { PromotionFormPage } from '../Promotions/PromotionFormPage';
import { PromotionDetailPage } from '../Promotions/PromotionDetailPage';
import { RecommendationsPage } from '../Promotions/RecommendationsPage';
import { CouponReportPage } from '../Promotions/CouponReportPage';
import { VoucherCampaignsPage } from '../Vouchers/VoucherCampaignsPage';
import { VoucherCampaignPage } from '../Vouchers/VoucherCampaignPage';
import { VoucherRedemptionsPage } from '../Vouchers/VoucherRedemptionsPage';
import { VoucherPrintPage } from '../Vouchers/VoucherPrintPage';
import { VoucherReportsPage } from '../Vouchers/VoucherReportsPage';
import { CorporateAccountsPage } from '../Corporate/CorporateAccountsPage';
import { CorporateAccountPage } from '../Corporate/CorporateAccountPage';
import { CorporateAgreementPage } from '../Corporate/CorporateAgreementPage';
import { LoyaltyPage } from '../Customers/LoyaltyPage';
import { PlatformTenantsPage } from '../Platform/PlatformTenantsPage';
import { PlatformTenantPage } from '../Platform/PlatformTenantPage';
import { PlatformPlansPage } from '../Platform/PlatformPlansPage';
import { PlatformAdminsPage } from '../Platform/PlatformAdminsPage';
import { PlatformBackupsPage } from '../Platform/PlatformBackupsPage';
import { PlatformUpdatesPage } from '../Platform/PlatformUpdatesPage';
import { PortalLayout } from '../Layout/PortalLayout';
import { BrowserCashierPage } from '../Cashier/BrowserCashierPage';
import { AuthRoutes } from './AuthRoutes';
import { PORTAL_ROUTES } from './definitions/portal-routes.def';

export function AllRoutes() {
  return (
    <Routes>
      {AuthRoutes()}
      <Route path={PORTAL_ROUTES.CASHIER} element={<BrowserCashierPage />} />
      {/* Signed-in pages share the DineFlow frame (sidebar + top bar). */}
      <Route
        element={
          <ProtectedRoute>
            <PortalLayout />
          </ProtectedRoute>
        }
      >
        <Route path={PORTAL_ROUTES.DASHBOARD} element={<Dashboard />} />
        <Route path={PORTAL_ROUTES.SETTINGS} element={<Settings />} />
        <Route path={PORTAL_ROUTES.MENU} element={<MenuPage />} />
        <Route path={PORTAL_ROUTES.ORDERS} element={<OrdersPage />} />
        <Route path={PORTAL_ROUTES.CUSTOMERS} element={<CustomerDashboardPage />} />
        <Route path={PORTAL_ROUTES.CUSTOMERS_ALL} element={<CustomerListPage />} />
        <Route path={PORTAL_ROUTES.CUSTOMER} element={<CustomerProfilePage />} />
        <Route path={PORTAL_ROUTES.CUSTOMER_GROUPS} element={<CustomerSegmentsPage />} />
        <Route path={PORTAL_ROUTES.LOYALTY} element={<LoyaltyPage />} />
        <Route path={PORTAL_ROUTES.PROMOTIONS} element={<PromotionDashboardPage />} />
        <Route path={PORTAL_ROUTES.PROMOTIONS_ALL} element={<PromotionListPage />} />
        <Route path={PORTAL_ROUTES.PROMOTION_NEW} element={<PromotionFormPage />} />
        <Route path={PORTAL_ROUTES.PROMOTION} element={<PromotionDetailPage />} />
        <Route path={PORTAL_ROUTES.PROMOTION_EDIT} element={<PromotionFormPage key="edit" />} />
        <Route path={PORTAL_ROUTES.PROMOTION_SUGGESTIONS} element={<RecommendationsPage />} />
        <Route path={PORTAL_ROUTES.PROMOTION_COUPONS} element={<CouponReportPage />} />
        <Route path={PORTAL_ROUTES.VOUCHERS} element={<VoucherCampaignsPage />} />
        <Route path={PORTAL_ROUTES.VOUCHER_CAMPAIGN} element={<VoucherCampaignPage />} />
        <Route path={PORTAL_ROUTES.VOUCHER_USES} element={<VoucherRedemptionsPage />} />
        <Route path={PORTAL_ROUTES.VOUCHER_PRINT} element={<VoucherPrintPage />} />
        <Route path={PORTAL_ROUTES.VOUCHER_REPORTS} element={<VoucherReportsPage />} />
        <Route path={PORTAL_ROUTES.CORPORATE} element={<CorporateAccountsPage />} />
        <Route path={PORTAL_ROUTES.CORPORATE_ACCOUNT} element={<CorporateAccountPage />} />
        <Route path={PORTAL_ROUTES.CORPORATE_AGREEMENT} element={<CorporateAgreementPage />} />
        <Route path={PORTAL_ROUTES.TAX_DOCUMENTS} element={<TaxDocumentsPage />} />
        <Route path={PORTAL_ROUTES.REPORTS} element={<ReportsPage />} />
        <Route path={PORTAL_ROUTES.KITCHEN} element={<KitchenPage />} />
        <Route path={PORTAL_ROUTES.PURCHASING} element={<PurchasingPage />} />
        <Route path={PORTAL_ROUTES.FOOD_COST} element={<FoodCostPage />} />
        <Route path={PORTAL_ROUTES.TABLES} element={<TablesPage />} />
        <Route path={PORTAL_ROUTES.RESERVATIONS} element={<ReservationsPage />} />
        <Route path={PORTAL_ROUTES.STOCK} element={<StockPage />} />
        <Route path={PORTAL_ROUTES.SETUP} element={<SetupPage />} />
        <Route path={PORTAL_ROUTES.TILLS} element={<TillsPage />} />
        <Route path={PORTAL_ROUTES.STAFF} element={<StaffPage />} />
        <Route path={PORTAL_ROUTES.STAFF_ROLES} element={<RolesPage />} />
        <Route path={PORTAL_ROUTES.STAFF_TIME} element={<StaffTimePage />} />
        <Route path={PORTAL_ROUTES.FINANCE} element={<FinancePage />} />
        <Route path={PORTAL_ROUTES.ONLINE_ORDERS} element={<OnlineOrdersPage />} />
        <Route path={PORTAL_ROUTES.DELIVERY} element={<DeliveryPage />} />
        <Route path={PORTAL_ROUTES.ANALYTICS} element={<AnalyticsPage />} />
        <Route path={PORTAL_ROUTES.FEEDBACK} element={<FeedbackPage />} />
        <Route path={PORTAL_ROUTES.MARKETING} element={<MarketingPage />} />
        <Route path={PORTAL_ROUTES.MEAL_PLANS} element={<MealPlansPage />} />
        <Route path={PORTAL_ROUTES.CATERING} element={<CateringPage />} />
        <Route path={PORTAL_ROUTES.FRANCHISE} element={<FranchisePage />} />
        <Route path={PORTAL_ROUTES.MARKET} element={<MarketPage />} />
        <Route path={PORTAL_ROUTES.ASSISTANT} element={<AssistantPage />} />
        <Route path={PORTAL_ROUTES.BILLING} element={<BillingPage />} />
        <Route path={PORTAL_ROUTES.MODULES} element={<ModulesPage />} />
        {/* Stage 13: the API refuses these to anyone who is not a platform admin. */}
        <Route path={PORTAL_ROUTES.PLATFORM} element={<PlatformTenantsPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_TENANT} element={<PlatformTenantPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_PLANS} element={<PlatformPlansPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_FEATURES} element={<PlatformFeaturesPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_FEATURE_REQUESTS} element={<PlatformFeatureRequestsPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_ADMINS} element={<PlatformAdminsPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_BACKUPS} element={<PlatformBackupsPage />} />
        <Route path={PORTAL_ROUTES.PLATFORM_UPDATES} element={<PlatformUpdatesPage />} />
      </Route>
      <Route path={PORTAL_ROUTES.INDEX} element={<Navigate to={`/${PORTAL_ROUTES.DASHBOARD}`} replace />} />
      <Route path="*" element={<Navigate to={`/${PORTAL_ROUTES.DASHBOARD}`} replace />} />
    </Routes>
  );
}

export default AllRoutes;
