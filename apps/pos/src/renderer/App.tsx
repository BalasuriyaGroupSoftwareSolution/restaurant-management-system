import { useEffect } from 'react';
import { usePos } from './store';
import { PairingScreen } from './screens/PairingScreen';
import { SignInScreen } from './screens/SignInScreen';
import { HomeScreen } from './screens/HomeScreen';
import { BlockedScreen } from './screens/BlockedScreen';
import { KitchenScreen } from './screens/KitchenScreen';

export function App() {
  const state = usePos((s) => s.state);
  const refresh = usePos((s) => s.refresh);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  // The kitchen window (second screen) shows only tickets; no sign-in on it.
  if (window.location.hash === '#kitchen') return <KitchenScreen standalone />;
  if (!state) return <p className="p-8 text-lg">Starting…</p>;
  if (!state.paired) return <PairingScreen />;
  if (state.blocks.includes('DEVICE_REVOKED')) return <BlockedScreen state={state} />;
  if (!state.session) return <SignInScreen state={state} />;
  return <HomeScreen state={state} />;
}
