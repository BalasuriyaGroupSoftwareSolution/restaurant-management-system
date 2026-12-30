import { useEffect } from 'react';
import { TILL_PATH } from './till-link';

/** The old cashier address. It opens the website till, which brings over the old cashier's pairing and unsent sales. */
export const OpenTill = () => {
  useEffect(() => window.location.replace(TILL_PATH), []);
  return <p className="ui-page">Opening the till…</p>;
};
