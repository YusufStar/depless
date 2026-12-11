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
