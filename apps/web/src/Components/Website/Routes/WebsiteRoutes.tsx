import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Landing } from '../Landing/Landing';
import { BookingPage } from '../Booking/BookingPage';
import { KitchenScreenPage } from '../KitchenScreen/KitchenScreenPage';
import { StorePage } from '../Ordering/StorePage';
import { TrackPage } from '../Ordering/TrackPage';
import { KioskPage } from '../Ordering/KioskPage';
import { WaiterPage } from '../Ordering/WaiterPage';
import { FeedbackFormPage } from '../Feedback/FeedbackFormPage';
import { UnsubscribePage } from '../Unsubscribe/UnsubscribePage';
import { PolicyPage } from '../Legal/PolicyPage';
import { PRIVACY, REFUNDS, TERMS } from '../Legal/policies';
import { portalHref } from '../portal-link';
import { WEBSITE_ROUTES } from './definitions/website-routes.def';

/**
 * Sends the visitor to the same page in the DineFlow Cloud back office, keeping
 * any ?token=... from an email link. Old bookmarks and email links to this site
 * (login, sign-up, password reset, dashboard...) keep working this way.
 */
function ToPortal({ path }: { path: string }) {
  const { search, hash } = useLocation();
  useEffect(() => {
    window.location.replace(`${portalHref(path)}${search}${hash}`);
  }, [path, search, hash]);
  return null;
}

const TO_PORTAL = [
  WEBSITE_ROUTES.LOGIN,
  WEBSITE_ROUTES.SIGNUP,
  WEBSITE_ROUTES.FORGOT_PASSWORD,
  WEBSITE_ROUTES.RESET_PASSWORD,
  WEBSITE_ROUTES.VERIFY_EMAIL,
  WEBSITE_ROUTES.AUTH_CALLBACK,
  WEBSITE_ROUTES.DASHBOARD,
  WEBSITE_ROUTES.SETTINGS,
];

/** The public DineFlow site: one landing page; everything signed-in lives in the back office. */
export function WebsiteRoutes() {
  return (
    <Routes>
      <Route path={WEBSITE_ROUTES.INDEX} element={<Landing />} />
      <Route path={WEBSITE_ROUTES.BOOK} element={<BookingPage />} />
      <Route path={WEBSITE_ROUTES.KITCHEN_SCREEN} element={<KitchenScreenPage />} />
      <Route path={WEBSITE_ROUTES.ORDER} element={<StorePage />} />
      <Route path={WEBSITE_ROUTES.ORDER_TRACK} element={<TrackPage />} />
      <Route path={WEBSITE_ROUTES.KIOSK} element={<KioskPage />} />
      <Route path={WEBSITE_ROUTES.WAITER} element={<WaiterPage />} />
      <Route path={WEBSITE_ROUTES.FEEDBACK} element={<FeedbackFormPage />} />
      <Route path={WEBSITE_ROUTES.UNSUBSCRIBE} element={<UnsubscribePage />} />
      <Route path={WEBSITE_ROUTES.TERMS} element={<PolicyPage policy={TERMS} />} />
      <Route path={WEBSITE_ROUTES.PRIVACY} element={<PolicyPage policy={PRIVACY} />} />
      <Route path={WEBSITE_ROUTES.REFUNDS} element={<PolicyPage policy={REFUNDS} />} />
      {TO_PORTAL.map((p) => (
        <Route key={p} path={p} element={<ToPortal path={p} />} />
      ))}
      <Route path="*" element={<Navigate to={WEBSITE_ROUTES.INDEX} replace />} />
    </Routes>
  );
}

export default WebsiteRoutes;
