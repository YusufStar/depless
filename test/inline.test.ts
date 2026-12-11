import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const CLI = resolve('src/cli.ts');

// Stand-ins put first on PATH, so the test runs no real agent and no real package manager.
const FAKE_NPM = `#!/usr/bin/env node
const fs = require('fs');
const [cmd, ...rest] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (cmd === 'uninstall') {
  for (const n of rest) { delete pkg.dependencies?.[n]; delete pkg.devDependencies?.[n]; }
  fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\\n');
} else if (cmd === 'run') {
  const r = require('child_process').spawnSync(pkg.scripts[rest[0]], { shell: true, stdio: 'inherit' });
  process.exit(r.status);
}
`;
// Inlines tiny-utils when FAKE_AGENT_WRITES=1, does nothing otherwise.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('fs');
if (process.env.FAKE_AGENT_WRITES !== '1') process.exit(0);
fs.writeFileSync('src/local.ts', 'export const a = 1;\\nexport const b = 2;\\n');
const f = 'src/index.ts';
fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace("from 'tiny-utils'", "from './local.ts'"));
`;

function setup(withAgent = true): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = mkdtempSync(join(tmpdir(), 'depless-inline-'));
  cpSync('test/fixture', dir, { recursive: true });
  rmSync(join(dir, 'src/broken.js'));
  const pkgFile = join(dir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
  pkg.scripts.test = `node -e "process.exit(require('fs').existsSync('src/local.ts') ? 0 : 1)"`;
  writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
  const git = (...args: string[]) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');

  const bin = join(dir, '.bin-fake');
  mkdirSync(bin);
  writeFileSync(join(dir, '.git/info/exclude'), '.bin-fake/\n');
  symlinkSync(process.execPath, join(bin, 'node'));
  writeFileSync(join(bin, 'npm'), FAKE_NPM);
  chmodSync(join(bin, 'npm'), 0o755);
  if (withAgent) {
    writeFileSync(join(bin, 'claude'), FAKE_CLAUDE);
    chmodSync(join(bin, 'claude'), 0o755);
  }
  const { FORCE_COLOR, ...rest } = process.env;
  return { dir, env: { ...rest, NO_COLOR: '1', PATH: `${bin}:/usr/bin:/bin` } };
}

const fix = (dir: string, env: NodeJS.ProcessEnv, extra: NodeJS.ProcessEnv = {}) =>
  spawnSync(process.execPath, [CLI, 'fix', dir, '--inline', '--yes'], { encoding: 'utf8', env: { ...env, ...extra }, input: '' });
const deps = (dir: string) => Object.keys(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies);
const gitStatus = (dir: string) => spawnSync('git', ['status', '--porcelain'], { cwd: dir, encoding: 'utf8' }).stdout;

test('inline: agent replaces a package, checks pass, changes are kept', () => {
  const { dir, env } = setup();
  const res = fix(dir, env, { FAKE_AGENT_WRITES: '1' });
  assert.equal(res.status, 0, res.stdout + res.stderr);
  assert.equal(existsSync(join(dir, 'src/local.ts')), true);
  assert.equal(deps(dir).includes('tiny-utils'), false, 'inlined package uninstalled');
  assert.equal(deps(dir).includes('unused-pkg'), false, 'unused package uninstalled');
  assert.equal(deps(dir).includes('peer-plugin'), true, 'still imported, so kept');
  assert.match(res.stdout, /Inlined: tiny-utils/);
  assert.notEqual(gitStatus(dir), '', 'changes left for review, not committed');
});

test('inline: checks fail, everything is rolled back', () => {
  const { dir, env } = setup();
  const res = fix(dir, env); // the agent changes nothing, so the test script fails
  assert.equal(res.status, 1, res.stdout + res.stderr);
  assert.match(res.stderr, /rolled back/i);
  assert.equal(gitStatus(dir), '');
  assert.equal(deps(dir).includes('unused-pkg'), true);
});

test('inline: refuses a dirty work tree and a missing agent', () => {
  const dirty = setup();
  writeFileSync(join(dirty.dir, 'src/wip.ts'), 'export {};\n');
  const r1 = fix(dirty.dir, dirty.env);
  assert.equal(r1.status, 2);
  assert.match(r1.stderr, /uncommitted/);

  const noAgent = setup(false);
  const r2 = fix(noAgent.dir, noAgent.env);
  assert.equal(r2.status, 2);
  assert.match(r2.stderr, /No coding agent found/);
  assert.equal(gitStatus(noAgent.dir), '');
});
