import * as os from 'node:os';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

(async () => {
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

    if (addrs) {
      for (const addr of addrs) {
        if (addr.family === 'IPv4' && !addr.internal) {
          ip = addr.address;
          break;
        }
      }
    }
    if (ip !== 'localhost') break;
  }

  const envPath = path.resolve(__dirname, '../../.env');
  let envContent = '';

  if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
    envContent = fs.readFileSync(envPath, 'utf8');
  }

  // VITE_DEV_HOST=localhost in .env keeps the dashboard and API on one host
  // (the auth cookies are SameSite=Lax, so localhost and a LAN IP do not mix).
  if (process.env.VITE_DEV_HOST) ip = process.env.VITE_DEV_HOST;

  const API_PORT = process.env.VITE_API_PORT || '4010';
  const FRONTEND_PORT = process.env.VITE_FRONTEND_PORT || '4000';

  const VITE_BACKEND_API_URL = `http://${ip}:${API_PORT}`;
  const VITE_WEBSITE_URL = `http://${ip}:${FRONTEND_PORT}/_Pages/Website`;
  const VITE_PORTAL_URL = `http://${ip}:${FRONTEND_PORT}/_Pages/Portal`;

  const replaceOrAdd = (key, value) => {
    const regex = new RegExp(`^#?\\s*${key}=.*$`, 'm');
    if (regex.test(envContent)) {
      envContent = envContent.replace(regex, `${key}=${value}`);
    } else {
      envContent += (envContent.endsWith('\n') || envContent.length === 0 ? '' : '\n') + `${key}=${value}\n`;
    }
  };

  if (!process.env.CI) {
    replaceOrAdd('VITE_BACKEND_API_URL', VITE_BACKEND_API_URL);
    replaceOrAdd('VITE_WEBSITE_URL', VITE_WEBSITE_URL);
    replaceOrAdd('VITE_PORTAL_URL', VITE_PORTAL_URL);
    fs.writeFileSync(envPath, envContent, 'utf8');
  }

  const rootDir = path.resolve(__dirname, '../../');
  const viteArgs = [];

  if (process.argv.length >= 3) {
    const mode = process.argv[2];
    viteArgs.push('--mode', mode);
  }

  viteArgs.push('--host');

  // process.env still holds the .env values from before the rewrite, and Vite
  // prefers process.env over .env files: pass the new values so this run uses them.
  const env = {
    ...process.env,
    VITE_DEV_MODE: 'true',
    ...(!process.env.CI && { VITE_BACKEND_API_URL, VITE_WEBSITE_URL, VITE_PORTAL_URL }),
  };

  const viteCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const vite = spawn(viteCmd, ['vite', ...viteArgs], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
    env,
  });

  vite.on('exit', (code) => {
    console.log(`Vite exited with code ${code}`);
  });
})();
