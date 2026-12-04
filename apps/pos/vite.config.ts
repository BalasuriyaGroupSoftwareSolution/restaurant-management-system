import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { contentSecurityPolicy } from './src/main/security';

// The screens (renderer). Loaded from files in the installed app, so paths are relative.
export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    {
      // The shipped screens carry their CSP in the page too (file:// pages get no HTTP headers).
      name: 'dineflow-csp',
      apply: 'build',
      transformIndexHtml: (html) =>
        html.replace(
          '<head>',
          `<head>\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(null)}" />`,
        ),
    },
  ],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    // No source maps in the shipped app.
    sourcemap: false,
  },
  server: { port: 5183, strictPort: true },
});
