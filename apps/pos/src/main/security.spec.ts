import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  contentSecurityPolicy,
  isAllowedNavigation,
  isTrustedSender,
  permissionAllowed,
  secureWebPreferences,
} from './security.js';

/**
 * One test per line of the "Electron security" checklist in the architecture
 * doc. If someone weakens a setting, this fails.
 */
describe('Electron security checklist', () => {
  const prefs = secureWebPreferences('/app/preload.cjs');
  const appUrl = 'file:///C:/Program%20Files/DineFlow%20POS/resources/app.asar/dist/renderer/index.html';

  it('1. context isolation on', () => expect(prefs.contextIsolation).toBe(true));
  it('2. no Node.js in the screens, workers or frames', () => {
    expect(prefs.nodeIntegration).toBe(false);
    expect(prefs.nodeIntegrationInWorker).toBe(false);
    expect(prefs.nodeIntegrationInSubFrames).toBe(false);
  });
  it('3. renderer sandboxed', () => expect(prefs.sandbox).toBe(true));
  it('4. web security on, no insecure content, no webview', () => {
    expect(prefs.webSecurity).toBe(true);
    expect(prefs.allowRunningInsecureContent).toBe(false);
    expect(prefs.webviewTag).toBe(false);
    expect(prefs.experimentalFeatures).toBe(false);
  });

  it('5. strict Content Security Policy: no inline scripts, no eval, no remote code', () => {
    const csp = contentSecurityPolicy(null);
    expect(csp).toContain(`script-src 'self'`);
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
    expect(csp).toContain(`object-src 'none'`);
    expect(csp).toContain(`frame-src 'none'`);
    expect(csp).not.toContain('https:');
  });

  it('6. navigation limited to the app itself', () => {
    expect(isAllowedNavigation(appUrl, appUrl)).toBe(true);
    expect(isAllowedNavigation('https://evil.example.com', appUrl)).toBe(false);
    expect(isAllowedNavigation('file:///C:/Windows/System32/cmd.exe', appUrl)).toBe(false);
    expect(isAllowedNavigation('not a url', appUrl)).toBe(false);
    expect(isAllowedNavigation('http://localhost:5183/x', 'http://localhost:5183/')).toBe(true);
    expect(isAllowedNavigation('http://localhost:9999/', 'http://localhost:5183/')).toBe(false);
  });

  it('7. only the POS window may call the main process', () => {
    expect(isTrustedSender(appUrl, true, appUrl)).toBe(true);
    expect(isTrustedSender(appUrl, false, appUrl)).toBe(false); // an iframe
    expect(isTrustedSender('https://evil.example.com', true, appUrl)).toBe(false);
    expect(isTrustedSender(undefined, true, appUrl)).toBe(false);
  });

  it('8. every browser permission refused (camera, USB, serial, notifications...)', () => {
    for (const p of ['media', 'geolocation', 'notifications', 'usb', 'serial', 'hid', 'clipboard-read', 'openExternal']) {
      expect(permissionAllowed(p)).toBe(false);
    }
  });

  it('9. packaged app: Electron fuses lock out run-as-node, --inspect and NODE_OPTIONS; asar integrity on', () => {
    const config = readFileSync(join(__dirname, '../../electron-builder.yml'), 'utf8');
    for (const line of [
      'runAsNode: false',
      'enableNodeOptionsEnvironmentVariable: false',
      'enableNodeCliInspectArguments: false',
      'enableEmbeddedAsarIntegrityValidation: true',
      'onlyLoadAppFromAsar: true',
    ]) {
      expect(config).toContain(line);
    }
    expect(config).toContain('deleteAppDataOnUninstall: false'); // uninstalling never deletes unsent orders
  });
});
