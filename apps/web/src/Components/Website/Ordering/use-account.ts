import { useCallback, useEffect, useState } from 'react';
import { orderApi } from './ordering-api';

export interface Account {
  customer: { name: string; phone: string; email: string | null; marketingConsent: boolean };
  loyalty: { points: number; pointValueMinor: number; minRedeemPoints: number; maxRedeemBp: number } | null;
  orders?: { number: string; placedAt: string; scheduledFor: string | null; totalMinor: number; status: string; lines: { productId: string; variantId: string | null; modifierIds: string[]; quantity: number; name: string; variantName: string | null }[] }[];
}
const key = (slug: string) => `df-customer-${slug}`;

/** The signed-in customer for this restaurant's store, kept on this browser. */
export function useAccount(slug: string) {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(key(slug)));
  const [account, setAccount] = useState<Account | null>(null);
  const reload = useCallback(() => {
    if (!token) return;
    orderApi<Account>(`/public/order/account/${encodeURIComponent(slug)}`, { token })
      .then(setAccount)
      .catch(() => {
        localStorage.removeItem(key(slug));
        setToken(null);
        setAccount(null);
      });
  }, [slug, token]);
  useEffect(reload, [reload]);
  const signedIn = (t: string) => {
    localStorage.setItem(key(slug), t);
    setToken(t);
  };
  const signOut = () => {
    if (token) void orderApi(`/public/order/account/${encodeURIComponent(slug)}/sign-out`, { method: 'POST', token }).catch(() => undefined);
    localStorage.removeItem(key(slug));
    setToken(null);
    setAccount(null);
  };
  return { token, account: token ? account : null, signedIn, signOut, reload };
}
