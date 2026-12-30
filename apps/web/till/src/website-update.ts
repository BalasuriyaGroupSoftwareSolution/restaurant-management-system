/** Finds and starts a newer version of the website till. It is downloaded in full first, so it also starts with no internet. */
const registration = () => navigator.serviceWorker?.getRegistration('/till/');

export async function registerOffline(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('/till/sw.js', { scope: '/till/' });
}

export async function checkForUpdate(): Promise<string | null> {
  const reg = await registration();
  if (!reg) return null;
  await reg.update().catch(() => undefined); // offline: a version already downloaded still counts
  const installing = reg.installing;
  if (installing && reg.active) {
    await new Promise<void>((resolve) => {
      const check = () => (installing.state === 'installed' || installing.state === 'redundant') && resolve();
      installing.addEventListener('statechange', check);
      check();
      setTimeout(resolve, 60_000);
    });
  }
  if (!reg.waiting) return null;
  const waiting = reg.waiting;
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = ({ data }) => resolve(String(data));
    waiting.postMessage('version', [port2]);
    setTimeout(() => resolve(null), 5_000);
  });
}

export async function startUpdate(): Promise<void> {
  const reg = await registration();
  if (!reg?.waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
  reg.waiting.postMessage('start');
}
