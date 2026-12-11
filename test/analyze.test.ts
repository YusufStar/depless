import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseRegistryDoc } from '../src/registry.ts';

// Plain output even when the test runs under a TTY that sets FORCE_COLOR (e.g. npm publish in a terminal).
const { FORCE_COLOR, ...env } = { ...process.env, NO_COLOR: '1' };
const cli = (...args: string[]) =>
  spawnSync(process.execPath, ['src/cli.ts', 'analyze', 'test/fixture', ...args], { encoding: 'utf8', env });

test('fixture verdicts, usage and risk', () => {
  const res = cli('--json', '--offline', '--fail-on', 'none');
  assert.equal(res.status, 0, res.stderr);
  const { packages, summary } = JSON.parse(res.stdout);
  const by = Object.fromEntries(packages.map((p: any) => [p.name, p]));

  const verdicts = Object.fromEntries(packages.map((p: any) => [p.name, p.verdict]));
  assert.deepEqual(verdicts, {
    'unused-pkg': 'remove',
    'tiny-utils': 'inline',
    'peer-plugin': 'inline',
    'has-hook-dep': 'inline',
    'ghost-pkg': 'inline',
    'dyn-lib': 'review',
    'lonely-dev': 'review',
    'peer-core': 'keep',
    'native-addon': 'keep',
    'config-only': 'keep',
    'vue-only': 'keep',
    'cli-tool': 'keep',
  });
  assert.equal(packages[0].name, 'unused-pkg', 'remove comes first');
  assert.equal('@types/foo' in by, false);
  assert.deepEqual(by['tiny-utils'].exports, ['a', 'b']);
  assert.equal(by['dyn-lib'].ambiguous, true);
  assert.equal(by['cli-tool'].dev, true);
  assert.equal(by['has-hook-dep'].transitiveCount, 1);
  assert.deepEqual(by['has-hook-dep'].risk, ['install-script']);
  assert.deepEqual(by['ghost-pkg'].risk, ['not-installed']);
  assert.equal(summary.total, 12);
  assert.equal(summary.removable, 5);
  assert.equal(summary.freedPackages, 5); // unused-pkg, tiny-utils, peer-plugin, has-hook-dep, hooked
  assert.equal(summary.unparsed, 1);
  assert.match(res.stderr, /1 file could not be parsed/);
});

test('exit codes', () => {
  assert.equal(cli('--offline').status, 1); // default --fail-on inline
  assert.equal(cli('--offline', '--fail-on', 'remove').status, 1);
  assert.equal(cli('--offline', '--fail-on', 'none').status, 0);
  assert.equal(cli('--fail-on', 'bogus').status, 2);
  const missing = spawnSync(process.execPath, ['src/cli.ts', 'analyze', 'test/nope'], { encoding: 'utf8' });
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /No package\.json/);
});

test('table output', () => {
  const out = cli('--offline', '--fail-on', 'none').stdout;
  assert.match(out, /^package\s+verdict\s+usage\s+transitive\s+size\s+risk/);
  assert.match(out, /tiny-utils\s+INLINE\s+2 \(a, b\)/);
  assert.match(out, /5\/12 dependencies can be removed or inlined/);
  assert.match(out, /→ 5 fewer packages, \d+ B less\./);
});

test('parseRegistryDoc', () => {
  const doc = {
    maintainers: [{ name: 'x' }],
    time: { '1.0.0': '2020-01-01T00:00:00.000Z' },
    versions: { '1.0.0': { deprecated: 'use y' } },
  };
  assert.deepEqual(parseRegistryDoc(doc, '1.0.0'), { maintainers: 1, published: '2020-01-01T00:00:00.000Z', deprecated: true });
  assert.deepEqual(parseRegistryDoc({}, '1.0.0'), { maintainers: 0, published: null, deprecated: false });
});

test('next steps in table and JSON', () => {
  const out = cli('--offline', '--fail-on', 'none').stdout;
  assert.match(out, /Next steps/);
  assert.match(out, /npm uninstall unused-pkg/);
  assert.match(out, /npx depless fix/);
  assert.match(out, /- tiny-utils: a, b/);

  const { nextSteps } = JSON.parse(cli('--json', '--offline', '--fail-on', 'none').stdout);
  assert.equal(nextSteps.packageManager, 'npm');
  assert.equal(nextSteps.remove, 'npm uninstall unused-pkg');
  assert.match(nextSteps.inlinePrompt, /- tiny-utils: a, b/);
});

test('fix', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['src/cli.ts', 'fix', 'test/fixture', ...args], { encoding: 'utf8', env, input: '' });
  const dry = run('--dry-run');
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /unused-pkg/);
  assert.match(dry.stdout, /npm uninstall unused-pkg/);
  const unconfirmed = run(); // stdin is not a TTY and no --yes: refuse instead of guessing
  assert.equal(unconfirmed.status, 2);
  assert.match(unconfirmed.stderr, /--yes/);
});
