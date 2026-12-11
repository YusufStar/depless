import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanSource, packageOf, type UsageMap } from '../src/scan.ts';

function scan(code: string, file = 'f.ts'): Record<string, { exports: string[]; ambiguous: boolean }> {
  const usage: UsageMap = new Map();
  assert.equal(scanSource(file, code, usage), true);
  return Object.fromEntries([...usage].map(([k, u]) => [k, { exports: [...u.exports].sort(), ambiguous: u.ambiguous }]));
}

test('packageOf', () => {
  assert.deepEqual(packageOf('lodash/map'), { name: 'lodash', sub: 'map' });
  assert.deepEqual(packageOf('@s/p/sub/x'), { name: '@s/p', sub: 'sub/x' });
  assert.deepEqual(packageOf('react'), { name: 'react', sub: null });
  assert.equal(packageOf('./local'), null);
  assert.equal(packageOf('node:fs'), null);
  assert.equal(packageOf('fs'), null);
  assert.equal(packageOf('#internal'), null);
});

test('ESM imports', () => {
  assert.deepEqual(scan(`
    import type { T } from 'types-only';
    import a, { b, type C } from 'pa';
    import { 'str' as s } from 'pstr';
    import 'side-effect';
    export { e } from 'pe';
    export * from 'pstar';
    import('pdyn');
    import x from 'lodash/map';
  `), {
    pa: { exports: ['b', 'default'], ambiguous: false },
    pstr: { exports: ['str'], ambiguous: false },
    'side-effect': { exports: [], ambiguous: true },
    pe: { exports: ['e'], ambiguous: false },
    pstar: { exports: [], ambiguous: true },
    pdyn: { exports: [], ambiguous: true },
    lodash: { exports: ['map'], ambiguous: false },
  });
});

test('namespace import', () => {
  assert.deepEqual(scan(`import * as ns from 'pn'; ns.x(); ns.y; type Q = ns.T;`), { pn: { exports: ['x', 'y'], ambiguous: false } });
  assert.deepEqual(scan(`import * as ns from 'pn'; ns[k]();`), { pn: { exports: [], ambiguous: true } });
  assert.deepEqual(scan(`import * as ns from 'pn'; f(ns);`), { pn: { exports: [], ambiguous: true } });
  assert.deepEqual(scan(`import * as ns from 'pn'; const o = { ns: 1 }; o.ns;`), { pn: { exports: [], ambiguous: false } });
});

test('require', () => {
  assert.deepEqual(scan(`
    const { r1, r2: alias } = require('pr');
    const q = require('pq'); q.foo(); q();
    require('pm').bar;
    require('pc')(1);
    require('pside');
    const { ...rest } = require('prest');
  `, 'f.js'), {
    pr: { exports: ['r1', 'r2'], ambiguous: false },
    pq: { exports: ['default', 'foo'], ambiguous: false },
    pm: { exports: ['bar'], ambiguous: false },
    pc: { exports: ['default'], ambiguous: false },
    pside: { exports: [], ambiguous: true },
    prest: { exports: [], ambiguous: true },
  });
});

test('parse error returns false', () => {
  assert.equal(scanSource('bad.js', 'import {', new Map()), false);
});

test('scanProject follows imports that leave the package (tsconfig paths, relative)', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join, dirname } = await import('node:path');
  const { scanProject } = await import('../src/scan.ts');
  const root = mkdtempSync(join(tmpdir(), 'depless-ws-'));
  const files: Record<string, string> = {
    // tsconfig with comments and a "/*" inside a string, as real ones have
    'apps/worker/tsconfig.json': '{ // worker\n "compilerOptions": { /* web code */ "paths": { "@/*": ["../web/*"] }, }, }',
    'apps/worker/src/index.ts': "import { send } from '@/lib/mail';\nimport { run } from '../../../packages/shared/run';\nimport type { T } from '@/lib/types-only';",
    'apps/web/lib/mail.ts': "import nodemailer from 'nodemailer';\nexport { helper } from './helper.js';",
    'apps/web/lib/helper.ts': "import { S3Client } from '@aws-sdk/client-s3';",
    'apps/web/lib/types-only.ts': "import 'never-reached';",
    'packages/shared/run.ts': "export * from 'zod';",
    'apps/web/lib/unrelated.ts': "import 'not-imported-by-worker';",
  };
  for (const [f, body] of Object.entries(files)) {
    mkdirSync(join(root, dirname(f)), { recursive: true });
    writeFileSync(join(root, f), body);
  }
  const { usage } = scanProject(join(root, 'apps/worker'));
  assert.deepEqual([...usage.get('nodemailer')!.exports], ['default']);
  assert.deepEqual([...usage.get('@aws-sdk/client-s3')!.exports], ['S3Client']);
  assert.ok(usage.has('zod'));
  assert.ok(!usage.has('never-reached'), 'type-only imports are not followed');
  assert.ok(!usage.has('not-imported-by-worker'), 'only files the package imports are scanned');
});
