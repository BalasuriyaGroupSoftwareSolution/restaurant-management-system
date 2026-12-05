import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get the network IP address
const interfaces = os.networkInterfaces();
let ip = 'localhost';

// Required for support with Windows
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

  for (const addr of addrs) {
    if (addr.family === 'IPv4' && !addr.internal) {
      ip = addr.address;
      break;
    }
  }
  if (ip !== 'localhost') break;
}

// Update .env file for docker deployment
const envPath = path.resolve(__dirname, '../../.env');
let envContent = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';

function getEnv(key, fallback) {
  const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match ? match[1].trim() : fallback;
}

// Environment Guard: Never allow dev-start to run in or modify production
if ((process.env.NODE_ENV ?? getEnv('NODE_ENV')) === 'production') {
  console.error('Refusing to run dev-start.js in a production environment (NODE_ENV=production).');
  process.exit(1);
}

const DOCKER_API_PORT = getEnv('DOCKER_API_PORT', '3000');
const DOCKER_GARAGE_PORT = getEnv('DOCKER_GARAGE_PORT', '7030');

// Set URLs in variables
const API_URL = `http://${ip}:${DOCKER_API_PORT}`;
const AWS_ENDPOINT = `http://${ip}:${DOCKER_GARAGE_PORT}`;

const replaceOrAdd = (key, value) => {
  const regex = new RegExp(`^#?\\s*${key}=.*$`, 'm');
  if (regex.test(envContent)) {
    envContent = envContent.replace(regex, `${key}=${value}`);
  } else {
    envContent += (envContent.endsWith('\n') || envContent.length === 0 ? '' : '\n') + `${key}=${value}\n`;
  }
};

replaceOrAdd('API_URL', API_URL);
// The API runs on this computer and reaches the Docker services through their
// published ports, so seed and migration commands work with the same .env.
replaceOrAdd('PORT', DOCKER_API_PORT);
replaceOrAdd('DB_HOST', 'localhost');
replaceOrAdd('DB_PORT', getEnv('DOCKER_DB_PORT', '5432'));
replaceOrAdd('REDIS_HOST', 'localhost');
replaceOrAdd('REDIS_PORT', getEnv('DOCKER_REDIS_PORT', '6379'));
replaceOrAdd('AWS_ENDPOINT', AWS_ENDPOINT);

function isLocalHostname(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === ip ||
    hostname.endsWith('.localhost')
  );
}

// Update ALLOWED_ORIGINS non-destructively: preserve remote origins, merge local IP/localhost
const rawAllowedOrigins = getEnv('ALLOWED_ORIGINS', '');
if (rawAllowedOrigins) {
  const preservedOrigins = [];
  const localPorts = new Set();

  rawAllowedOrigins.split(',').forEach((item) => {
    const trimmed = item.trim();
    if (!trimmed) return;

    try {
      const url = new URL(trimmed);
      if (isLocalHostname(url.hostname)) {
        if (url.port) {
          localPorts.add(url.port);
        }
      } else {
        preservedOrigins.push(url.origin);
      }
    } catch {
      preservedOrigins.push(trimmed);
    }
  });

  const mergedOrigins = new Set(preservedOrigins);

  localPorts.forEach((port) => {
    const portSuffix = port ? `:${port}` : '';
    mergedOrigins.add(`http://localhost${portSuffix}`);
    mergedOrigins.add(`http://127.0.0.1${portSuffix}`);
    if (ip !== 'localhost' && ip !== '127.0.0.1') {
      mergedOrigins.add(`http://${ip}${portSuffix}`);
    }
  });

  if (mergedOrigins.size > 0) {
    replaceOrAdd('ALLOWED_ORIGINS', Array.from(mergedOrigins).join(','));
  }
}

fs.writeFileSync(envPath, envContent);

// Start the database, Redis and storage in Docker (in the background), then
// run the API itself on this computer with hot reload. The API is not run in
// Docker any more: it needs the shared workspace packages (packages/*), which
// a container of apps/api alone cannot see.
const rootDir = path.resolve(__dirname, '../../');
const composeFiles = process.platform === 'win32' ? ['-f', 'docker-compose.yml', '-f', 'docker-compose.windows.yml'] : [];
// An old API container from before this change would keep failing; remove it.
try {
  execSync('docker rm -f dineflow-api-dev', { stdio: 'ignore' });
} catch {
  // not there
}
console.log('Starting PostgreSQL, Redis and storage in Docker...');
try {
  execSync(['docker', 'compose', ...composeFiles, 'up', '-d', '--wait'].join(' '), { cwd: rootDir, stdio: 'inherit' });
} catch {
  // Start the API anyway: /health then shows which service is down.
  console.warn('Not every Docker service is healthy (see above). Is Docker Desktop running? Starting the API anyway.');
}

const api = spawn('pnpm', ['start:dev'], { cwd: rootDir, stdio: 'inherit', shell: true, env: process.env });

console.log(`API starting at ${API_URL} (also http://localhost:${DOCKER_API_PORT}); wait for "Application started".`);

api.on('exit', (code) => {
  console.log(`API exited with code ${code}. The database keeps running; stop it with: docker compose stop`);
  process.exit(code ?? 0);
});
