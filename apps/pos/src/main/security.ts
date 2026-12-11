/**
 * Electron security settings for the POS, in one place so a test can check
 * every line of the "Electron security" checklist in the architecture doc.
 * Nothing here imports Electron, so it runs in plain Node tests.
 */

/** BrowserWindow webPreferences for the POS window. */
export function secureWebPreferences(preloadPath: string) {
  return {
    preload: preloadPath,
    contextIsolation: true, // the page cannot reach the preload's objects
    nodeIntegration: false, // no Node.js in the page
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true, // the page runs in Chromium's sandbox
    webSecurity: true, // same-origin policy stays on
    allowRunningInsecureContent: false,
    experimentalFeatures: false,
    webviewTag: false, // no <webview>
    navigateOnDragDrop: false,
    spellcheck: false,
    devTools: true, // switched off in packaged builds by the caller
  } as const;
}

/**
 * Content Security Policy for the screens: only the app's own code, no
 * inline scripts, no eval, no remote content. The screens never call the
 * internet themselves; the main process does.
 */
export function contentSecurityPolicy(devServerOrigin: string | null): string {
  const self = devServerOrigin ? `'self' ${devServerOrigin}` : `'self'`;
  const connect = devServerOrigin ? `'self' ${devServerOrigin} ${devServerOrigin.replace(/^http/, 'ws')}` : `'self'`;
  return [
    `default-src ${self}`,
    `script-src ${self}`,
    // Tailwind and React inject style attributes; styles cannot run code.
    `style-src ${self} 'unsafe-inline'`,
    // dfimg: menu photos the main process keeps on this PC (cloud/menu-images.ts).
    `img-src ${self} data: dfimg:`,
    `font-src ${self} data:`,
    `connect-src ${connect}`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'none'`,
    `frame-ancestors 'none'`,
    `frame-src 'none'`,
  ].join('; ');
}

/** The window may only show the app itself. Everything else is blocked. */
export function isAllowedNavigation(target: string, appUrl: string): boolean {
  let to: URL;
  let app: URL;
  try {
    to = new URL(target);
    app = new URL(appUrl);
  } catch {
    return false;
  }
  if (app.protocol === 'file:') return to.protocol === 'file:' && to.pathname === app.pathname;
  return to.origin === app.origin;
}

/**
 * Only the POS window's own top frame may call the main process. Frames
 * from anywhere else (an injected iframe, a page navigated away) are refused.
 */
export function isTrustedSender(senderUrl: string | undefined, isMainFrame: boolean, appUrl: string): boolean {
  if (!senderUrl || !isMainFrame) return false;
  return isAllowedNavigation(senderUrl, appUrl);
}

/** No camera, microphone, location, notifications, USB, HID or serial for the page. Hardware is main-process only. */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set();

export function permissionAllowed(permission: string): boolean {
  return ALLOWED_PERMISSIONS.has(permission);
}

/** Command-line switches the packaged app refuses (debugging hooks an attacker could use). */
export const FORBIDDEN_SWITCHES = ['inspect', 'inspect-brk', 'remote-debugging-port', 'js-flags'] as const;
