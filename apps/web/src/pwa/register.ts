export function registerPwaServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.register('/pwa-sw.js', { scope: '/' }).catch((error: unknown) => {
    console.error('DineFlow offline app shell could not be registered.', error);
  });
}
