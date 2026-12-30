import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import os from 'node:os';

const FRONTEND_PORT = 4000;

function getNetworkIP(): string {
  const interfaces = os.networkInterfaces();
  let ip = 'localhost';

  for (const [name, addrs] of Object.entries(interfaces)) {
    const lname = name.toLowerCase();
    if (
      lname.startsWith('docker') ||
      lname.startsWith('br-') ||
      lname.startsWith('veth') ||
      lname === 'lo'
    ) {
      continue;
    }
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        ip = addr.address;
        break;
      }
    }
    if (ip !== 'localhost') break;
  }
  return ip;
}

const sourceRoot = resolve(import.meta.dirname, 'src');
const devInfoEntry = resolve(sourceRoot, '_Pages/DevInfo/index.html');
const websiteEntry = resolve(sourceRoot, '_Pages/Website/index.html');
const portalEntry = resolve(sourceRoot, '_Pages/Portal/index.html');

export default defineConfig(({ command, mode }) => {
  const singleAppBuild = command === 'build' && (mode === 'website' || mode === 'portal');
  const root = singleAppBuild
    ? resolve(sourceRoot, mode === 'portal' ? '_Pages/Portal' : '_Pages/Website')
    : sourceRoot;
  let input: Record<string, string> | string;
  let outputDir: string;
  let serverOpen: string;

  if (mode === 'website') {
    input = singleAppBuild ? resolve(root, 'index.html') : websiteEntry;
    outputDir = resolve(import.meta.dirname, 'dist-website');
    serverOpen = '_Pages/Website/';
  } else if (mode === 'portal') {
    input = singleAppBuild ? resolve(root, 'index.html') : portalEntry;
    outputDir = resolve(import.meta.dirname, 'dist-portal');
    serverOpen = '_Pages/Portal/';
  } else {
    input = {
      devInfo: devInfoEntry,
      website: websiteEntry,
      portal: portalEntry,
    };
    outputDir = resolve(import.meta.dirname, 'dist');
    serverOpen = '_Pages/DevInfo/';
  }

  const networkIP = getNetworkIP();
  const applicationEntry = `http://${networkIP}:${FRONTEND_PORT}/${serverOpen}`;

  return {
    root,
    base: '/',
    envDir: resolve(import.meta.dirname),
    plugins: [
      react(),
      {
        name: 'spa-fallback-middleware',
        apply: 'serve',
        configureServer(viteDevServer) {
          return () => {
            viteDevServer.middlewares.use((req, _res, next) => {
              if (!req.originalUrl) return;
              if (req.originalUrl.startsWith('/_Pages/Website')) {
                req.url = '/_Pages/Website/index.html';
              } else if (req.originalUrl.startsWith('/_Pages/Portal')) {
                req.url = '/_Pages/Portal/index.html';
              }
              next();
            });
          };
        },
      },
    ],
    publicDir: resolve(import.meta.dirname, 'public'),
    build: {
      outDir: outputDir,
      emptyOutDir: true,
      rollupOptions: {
        input,
      },
    },
    server: {
      open: applicationEntry,
      port: FRONTEND_PORT,
      cors: true,
      // The website till has its own dev server: pnpm --filter @dineflow/web dev-till
      proxy: { '^/till/': 'http://localhost:4001' },
      host: true,
    },
  };
});
