#!/usr/bin/env node
/**
 * Stage 1 acceptance checks. Run from the repository root:
 *
 *   node scripts/verify-stage1.mjs              # full run (install, build, typecheck, lint, test)
 *   node scripts/verify-stage1.mjs --skip-build # quick checks only (used by CI after its own build)
 *
 * Exits with code 1 if any check fails. Works the same in PowerShell, cmd and bash.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const skipBuild = process.argv.includes('--skip-build');
const results = [];

function check(name, fn) {
  try {
    const detail = fn();
    results.push({ name, ok: true, detail: detail ?? '' });
  } catch (error) {
    results.push({ name, ok: false, detail: error instanceof Error ? error.message : String(error) });
  }
}

function run(command) {
  return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const rootPackage = JSON.parse(readFileSync('package.json', 'utf8'));

// 1. Tool versions
check('Node.js is 22.12 or newer', () => {
  const [major, minor] = process.versions.node.split('.').map(Number);
  assert(major > 22 || (major === 22 && minor >= 12), `found ${process.version}`);
  return process.version;
});

check('pnpm matches packageManager', () => {
  const expected = rootPackage.packageManager.replace('pnpm@', '');
  const actual = run('pnpm -v').trim();
  assert(actual === expected, `expected ${expected}, found ${actual}`);
  return actual;
});

// 2. Workspace layout
check('Workspace layout (apps/api, apps/web, packages/shared-types)', () => {
  for (const path of ['apps/api/package.json', 'apps/web/package.json', 'packages/shared-types/package.json', 'pnpm-workspace.yaml', 'turbo.json', 'pnpm-lock.yaml']) {
    assert(existsSync(path), `missing ${path}`);
  }
  for (const stale of ['api', 'web', 'apps/api/pnpm-lock.yaml', 'apps/web/pnpm-lock.yaml', 'apps/api/pnpm-workspace.yaml', 'apps/web/pnpm-workspace.yaml']) {
    assert(!existsSync(stale), `${stale} should not exist any more`);
  }
});

check('Package names use the @dineflow scope', () => {
  for (const path of ['apps/api/package.json', 'apps/web/package.json', 'packages/shared-types/package.json']) {
    const name = JSON.parse(readFileSync(path, 'utf8')).name;
    assert(name.startsWith('@dineflow/'), `${path} is named ${name}`);
  }
});

// 3. Line endings: Git must store LF for every text file except Windows scripts.
check('Git stores LF line endings', () => {
  const lines = run('git ls-files --eol').split('\n').filter(Boolean);
  const bad = lines.filter((line) => {
    const [index, , attr] = line.split(/\s+/);
    const path = line.split('\t')[1] ?? '';
    return index === 'i/crlf' && !/\.(ps1|bat|cmd)$/i.test(path) && !attr.includes('crlf');
  });
  assert(bad.length === 0, `${bad.length} files stored with CRLF, e.g. ${bad.slice(0, 3).map((l) => l.split('\t')[1]).join(', ')}`);
  return `${lines.length} files checked`;
});

check('Docker start script is LF in the working copy', () => {
  const script = readFileSync('apps/api/infra/start.sh', 'utf8');
  assert(!script.includes('\r\n'), 'apps/api/infra/start.sh has CRLF; run: git rm --cached -r -q . ; git reset --hard');
});

// 4. No template leftovers
check('No "Odysseus" template names left', () => {
  let found = '';
  try {
    found = run('git grep -n -i odysseus -- . ":!scripts/verify-stage1.mjs" ":!docs/acceptance"');
  } catch {
    return 'none';
  }
  throw new Error(`found:\n${found.split('\n').slice(0, 5).join('\n')}`);
});

// 5. Install, build, typecheck, lint, test
if (!skipBuild) {
  for (const [name, command] of [
    ['pnpm install --frozen-lockfile', 'pnpm install --frozen-lockfile'],
    ['pnpm build', 'pnpm build'],
    ['pnpm typecheck', 'pnpm typecheck'],
    ['pnpm lint (no errors)', 'pnpm lint'],
    ['pnpm test', 'pnpm test'],
  ]) {
    check(name, () => {
      // Strip colour codes so the test counts can be read from the output.
      const out = run(command).replace(/\x1b\[[0-9;]*m/g, '');
      const tests = [...out.matchAll(/Tests\s+(\d+) passed/g)].map((m) => Number(m[1]));
      return tests.length ? `${tests.reduce((a, b) => a + b, 0)} tests passed` : '';
    });
  }
}

// Report
let failed = 0;
for (const r of results) {
  if (!r.ok) failed++;
  console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
}
console.log(failed === 0 ? '\nStage 1 acceptance checks: ALL PASSED' : `\nStage 1 acceptance checks: ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
