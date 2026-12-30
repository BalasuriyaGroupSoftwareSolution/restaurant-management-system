import { dirname, resolve } from 'node:path';
import type { Plugin } from 'vite';

const here = import.meta.dirname;
const POS = resolve(here, '../../pos/src');
const shim = (name: string) => resolve(here, 'src/shims', name);
const screen = (name: string) => resolve(here, 'src/screens', name);

/** Packages and Node modules the till uses, and what stands in for them in a browser. */
const MODULES: Record<string, string> = {
  'better-sqlite3-multiple-ciphers': shim('sqlite.ts'),
  bcryptjs: shim('bcrypt.ts'),
  electron: shim('electron.ts'),
  'node:crypto': shim('node-crypto.ts'),
  'node:fs': shim('node-fs.ts'),
  'node:net': shim('node-net.ts'),
  'node:os': shim('node-os.ts'),
  'node:path': shim('node-path.ts'),
};

/** Till files that only make sense on Windows, and their tablet versions. */
const FILES: Record<string, string> = {
  'main/cloud/menu-images': shim('menu-images.ts'),
  'main/cloud/pos-updater': shim('pos-updater.ts'),
  'main/hub/hub-server': shim('hub-server.ts'),
  'renderer/screens/CustomerDisplaySettings': screen('CustomerDisplaySettings.tsx'),
  'renderer/screens/HubSettings': screen('KitchenScreenSettings.tsx'),
  'renderer/screens/PairingScreen': screen('PairingScreen.tsx'),
  'renderer/screens/PrinterSettings': screen('PrinterSettings.tsx'),
};

/**
 * Runs the Windows till's own code (apps/pos) in a browser. The till is not
 * copied or changed: only the parts that need Windows are swapped here, so
 * a fix to the till reaches tablets too.
 */
export function windowsTillInBrowser(keep: string[] = []): Plugin {
  return {
    name: 'dineflow-till-in-browser',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (source === 'bcryptjs/original') return this.resolve('bcryptjs', resolve(here, 'src/main.tsx'), { skipSelf: true });
      const from = importer?.split('?')[0]?.replace(/\\/g, '/');
      if (!from?.startsWith(`${POS.replace(/\\/g, '/')}/`)) return null;
      if (keep.includes(source)) return null;
      if (MODULES[source]) return MODULES[source];
      if (!source.startsWith('.')) return null;
      const target = resolve(dirname(from), source).replace(/\\/g, '/').slice(POS.length + 1).replace(/\.(js|tsx?)$/, '');
      return keep.includes(target) ? null : (FILES[target] ?? null);
    },
    transform(code, id) {
      const path = id.split('?')[0]!.replace(/\\/g, '/');
      if (path.startsWith(`${POS.replace(/\\/g, '/')}/main/`)) {
        // Rewritten in the text, because bundlers and test runners treat node: names as built in.
        const out = code.replace(/from '(node:[a-z]+)'/g, (all, name: string) => (keep.includes(name) || !MODULES[name] ? all : `from '${MODULES[name].replace(/\\/g, '/')}'`));
        return out === code ? null : { code: out, map: null };
      }
      // Menu photos: the service worker answers this address from the tablet's own copy.
      if (id.replace(/\\/g, '/').includes('/pos/src/renderer/') && code.includes('dfimg://menu/')) {
        return { code: code.replaceAll('dfimg://menu/', '/till/photo/'), map: null };
      }
      return null;
    },
  };
}
