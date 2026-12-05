import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from '../../../ProtectedRoute';
import { Dashboard } from '../Dashboard/Dashboard';
import { Settings } from '../Settings/Settings';
import { MenuPage } from '../Menu/MenuPage';
import { OrdersPage } from '../Orders/OrdersPage';
import { TaxDocumentsPage } from '../TaxDocuments/TaxDocumentsPage';
import { ReportsPage } from '../BackOffice/ReportsPage';
import { StockPage } from '../BackOffice/StockPage';
import { TillsPage } from '../BackOffice/TillsPage';
import { SetupPage } from '../BackOffice/SetupPage';
import { AuthRoutes } from './AuthRoutes';
import { PORTAL_ROUTES } from './definitions/portal-routes.def';

export function AllRoutes() {
  return (
    <Routes>
      {AuthRoutes()}
      <Route
        path={PORTAL_ROUTES.DASHBOARD}
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.SETTINGS}
        element={
          <ProtectedRoute>
            <Settings />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.MENU}
        element={
          <ProtectedRoute>
            <MenuPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.ORDERS}
        element={
          <ProtectedRoute>
            <OrdersPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.TAX_DOCUMENTS}
        element={
          <ProtectedRoute>
            <TaxDocumentsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.REPORTS}
        element={
          <ProtectedRoute>
            <ReportsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.STOCK}
        element={
          <ProtectedRoute>
            <StockPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.SETUP}
        element={
          <ProtectedRoute>
            <SetupPage />
          </ProtectedRoute>
        }
      />
      <Route
        path={PORTAL_ROUTES.TILLS}
        element={
          <ProtectedRoute>
            <TillsPage />
          </ProtectedRoute>
        }
      />
      <Route path={PORTAL_ROUTES.INDEX} element={<Navigate to={`/${PORTAL_ROUTES.DASHBOARD}`} replace />} />
      <Route path="*" element={<Navigate to={`/${PORTAL_ROUTES.DASHBOARD}`} replace />} />
    </Routes>
  );
}

export default AllRoutes;
