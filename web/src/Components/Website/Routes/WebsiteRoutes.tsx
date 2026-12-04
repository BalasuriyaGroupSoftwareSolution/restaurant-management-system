import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from '../../../ProtectedRoute';
import { Dashboard } from '../Dashboard/Dashboard';
import { Settings } from '../Settings/Settings';
import { AuthRoutes } from './AuthRoutes';
import { WEBSITE_ROUTES } from './definitions/website-routes.def';

export function WebsiteRoutes() {
  return (
    <Routes>
      {AuthRoutes()}
      <Route
        path={WEBSITE_ROUTES.DASHBOARD}
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />
      <Route
        path={WEBSITE_ROUTES.SETTINGS}
        element={
          <ProtectedRoute>
            <Settings />
          </ProtectedRoute>
        }
      />
      <Route path={WEBSITE_ROUTES.INDEX} element={<Navigate to={`/${WEBSITE_ROUTES.DASHBOARD}`} replace />} />
      <Route path="*" element={<Navigate to={`/${WEBSITE_ROUTES.DASHBOARD}`} replace />} />
    </Routes>
  );
}

export default WebsiteRoutes;
