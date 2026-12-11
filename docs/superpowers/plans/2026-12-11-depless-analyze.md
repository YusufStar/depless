# depless analyze: Uygulama Planı

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npx depless analyze` komutu: her bağımlılık için kodda ne kullanıldığını, transitive yükünü, risk bayraklarını ve REMOVE / INLINE / REVIEW / KEEP önerisini gösteren, npm'de yayınlanacak bir CLI.

**Architecture:** `scan` kaynak dosyaları oxc-parser ile parse edip paket başına kullanımı çıkarır. `deps` `node_modules`'u gezip transitive ağacı, boyutu, native ve install-script bilgisini toplar. `registry` npm'den bakımcı/yayın/deprecated bilgisini çeker. `score` öneriyi verir, `analyze` hepsini birleştirir, `report` tabloyu basar, `cli` argümanları ve çıkış kodunu yönetir.

**Tech Stack:** TypeScript (Node 24'te doğrudan çalışır, yayın için `tsc` 7 ile `dist/`'e derlenir), `oxc-parser` (tek çalışma zamanı bağımlılığı), `node:test`, `node:util` (`parseArgs`, `styleText`).

**Spec:** `docs/superpowers/specs/2026-12-11-depless-analyze-design.md`

**Not:** Bu plandaki kodun tamamı scratchpad'de prototiplendi: 9/9 test geçti, `tsc` strict derlemesi hatasız, json-server üzerinde çalıştırıldı. Kodu birebir kopyala; değiştirmen gerekirse önce testi güncelle.

**Ön koşul:** Node ≥ 22.18 (TS dosyalarını bayraksız çalıştırmak için; bu makinede 24.12). Bütün komutlar `~/Desktop/depless` içinde çalışır.

---

## Dosya yapısı

```
package.json, tsconfig.json, .gitignore, LICENSE, README.md
src/
  scan.ts      kaynak dosyaları listeler ve parse eder → paket başına kullanım + "adı geçiyor" metni
  deps.ts      package.json + node_modules → PkgInfo, transitive ağaç, peer adları
  registry.ts  npm registry → bakımcı sayısı, yayın tarihi, deprecated
  score.ts     kolaylık puanı, öneri, mentions(), aliases()
  analyze.ts   hepsini birleştirir → Row[] + Summary
  report.ts    terminal tablosu
  cli.ts       argümanlar, ön kontroller, çıkış kodu
test/
  scan.test.ts       import/require/namespace kalıpları
  analyze.test.ts    CLI'ı fixture üzerinde uçtan uca çalıştırır
  make-fixture.sh    test/fixture'ı üretir
  fixture/           üretilmiş ve commit'lenmiş sahte proje
```

---

### Task 1: Proje iskeleti

**Files:**
- Create: `package.json`, `tsconfig.json`, `.gitignore`, `LICENSE`

- [ ] **Step 1: `package.json` yaz**

```json
{
  "name": "depless",
  "version": "0.1.0",
  "description": "See what your code really uses from each dependency, what it pulls in, and which ones you can remove or inline.",
  "type": "module",
  "bin": { "depless": "dist/cli.js" },
  "files": ["dist"],
  "engines": { "node": ">=22.13" },
  "scripts": {
    "build": "tsc",
    "test": "node --test \"test/*.test.ts\"",
    "prepublishOnly": "npm run build && npm test"
  },
  "keywords": ["dependencies", "supply-chain", "node_modules", "bundle-size", "npm", "audit", "cli"],
  "license": "MIT",
  "dependencies": { "oxc-parser": "^0.162.0" },
  "devDependencies": { "@types/node": "^24.0.0", "typescript": "^7.0.2" }
}
```

- [ ] **Step 2: `tsconfig.json` yaz**

```json
{ "compilerOptions": { "target": "es2023", "module": "nodenext", "rewriteRelativeImportExtensions": true, "erasableSyntaxOnly": true, "verbatimModuleSyntax": true, "strict": true, "outDir": "dist", "rootDir": "src", "types": ["node"], "skipLibCheck": true }, "include": ["src"] }
```

- [ ] **Step 3: `.gitignore` yaz**

Kökte sabitlenmiş (`/`) desenler kullanılıyor; `test/fixture/node_modules` commit'lenecek, yok sayılmamalı.

```gitignore
/node_modules
/dist
*.tgz
```

- [ ] **Step 4: `LICENSE` yaz** (MIT, yıl 2026, sahibi: Yusuf Star)

```bash
cat > LICENSE <<'EOF'
MIT License

Copyright (c) 2026 Yusuf Star

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
EOF
```

- [ ] **Step 5: Bağımlılıkları kur**

Run: `npm install`
Expected: `node_modules/oxc-parser`, `node_modules/typescript` oluşur, `package-lock.json` yazılır.

- [ ] **Step 6: Commit**

```bash
git add package.json package-lock.json tsconfig.json .gitignore LICENSE
git commit -m "chore: project scaffold"
```

---

### Task 2: scan: import ve require kullanımını çıkar

**Files:**
- Create: `src/scan.ts`
- Test: `test/scan.test.ts`

- [ ] **Step 1: Başarısız testi yaz**

```ts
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
```

- [ ] **Step 2: Testin başarısız olduğunu gör**

Run: `node --test test/scan.test.ts`
Expected: FAIL, `Cannot find module '.../src/scan.ts'`

- [ ] **Step 3: `src/scan.ts` yaz**

Notlar:
- `walk` genel bir ESTree gezgini: `type` alanı olan her nesneyi ziyaret eder, ebeveyni de verir.
- İlk geçiş import/export/require'ları toplar; namespace ve `const x = require()` bağlamalarını `bindings`'e yazar.
- İkinci geçiş bu bağlamaların kullanıldığı yerlere bakar: `ns.x` → `x`, `ns[k]` veya `f(ns)` → belirsiz, `q()` → `default`.
- `use(spec, '')` paketi export eklemeden kaydeder (hiç üyesine erişilmeyen namespace yine de "kullanılıyor" sayılsın).
- `scanProject` ayrıca `text` döndürür: REMOVE'dan önce "adı projede geçiyor mu" kontrolü için.

```ts
import { parseSync } from 'oxc-parser';
import { builtinModules } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export interface Usage {
  exports: Set<string>;
  ambiguous: boolean;
  files: Set<string>;
}
export type UsageMap = Map<string, Usage>;

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
const DECLARATION = /\.d\.[cm]?ts$/;
// Files we do not parse but search as text, so a package used only there is never called unused.
const TEXT = /\.(?:vue|svelte|astro|mdx|html|css|scss|sass|less)$/;
const ROOT_CONFIG = /^(?:.+\.config\.[cm]?[jt]s|\.[\w.-]+rc(?:\.(?:json|js|cjs|mjs|ya?ml))?|tsconfig.*\.json|babel\.config\.json)$/;
const BUILTINS = new Set(builtinModules);

export function packageOf(spec: string): { name: string; sub: string | null } | null {
  if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('#') || spec.includes(':')) return null;
  const parts = spec.split('/');
  const n = spec.startsWith('@') ? 2 : 1;
  if (parts.length < n) return null;
  const name = parts.slice(0, n).join('/');
  if (BUILTINS.has(name)) return null;
  return { name, sub: parts.slice(n).join('/') || null };
}

export function listFiles(dir: string): string[] {
  let files: string[];
  try {
    files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28,
    }).split('\0');
  } catch {
    // ponytail: walks into node_modules before filtering; only used outside git repos
    files = readdirSync(dir, { recursive: true }) as string[];
  }
  return files.filter((f) => f && !f.split(/[\\/]/).some((s) => s === 'node_modules' || s === 'dist'));
}

type Node = { type: string; [key: string]: any };

function walk(node: unknown, parent: Node | null, visit: (n: Node, parent: Node | null) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, parent, visit);
    return;
  }
  if (node === null || typeof node !== 'object' || typeof (node as Node).type !== 'string') return;
  const n = node as Node;
  visit(n, parent);
  for (const key in n) {
    const v = n[key];
    if (v !== null && typeof v === 'object') walk(v, n, visit);
  }
}

function requireSpec(n: Node | null | undefined): string | null {
  if (n?.type !== 'CallExpression' || n.callee.type !== 'Identifier' || n.callee.name !== 'require') return null;
  const arg = n.arguments[0];
  return arg?.type === 'Literal' && typeof arg.value === 'string' ? arg.value : null;
}

const nameOf = (id: Node): string => id.name ?? id.value;

/** Adds what `code` uses from each package to `usage`. Returns false if the file does not parse. */
export function scanSource(file: string, code: string, usage: UsageMap): boolean {
  const { program, errors } = parseSync(file, code);
  if (errors.length) return false;

  const use = (spec: unknown, exp: string | null): void => {
    if (typeof spec !== 'string') return;
    const p = packageOf(spec);
    if (!p) return;
    let u = usage.get(p.name);
    if (!u) usage.set(p.name, (u = { exports: new Set(), ambiguous: false, files: new Set() }));
    u.files.add(file);
    if (p.sub) u.exports.add(p.sub);
    else if (exp === null) u.ambiguous = true;
    else if (exp !== '') u.exports.add(exp);
  };
  // local name -> package specifier, for `import * as ns` and `const x = require('p')`
  const bindings = new Map<string, string>();
  const handled = new Set<Node>();

  walk(program, null, (n, parent) => {
    switch (n.type) {
      case 'ImportDeclaration': {
        if (n.importKind === 'type') return;
        const spec = n.source.value;
        if (n.specifiers.length === 0) return use(spec, null); // side-effect import
        for (const s of n.specifiers) {
          if (s.type === 'ImportSpecifier') {
            if (s.importKind !== 'type') use(spec, nameOf(s.imported));
          } else if (s.type === 'ImportDefaultSpecifier') use(spec, 'default');
          else {
            use(spec, '');
            bindings.set(s.local.name, spec);
          }
        }
        return;
      }
      case 'ExportNamedDeclaration':
        if (n.source && n.exportKind !== 'type') {
          for (const s of n.specifiers) if (s.exportKind !== 'type') use(n.source.value, nameOf(s.local));
        }
        return;
      case 'ExportAllDeclaration':
        if (n.exportKind !== 'type') use(n.source.value, null);
        return;
      case 'VariableDeclarator': {
        const spec = requireSpec(n.init);
        if (spec === null) return;
        handled.add(n.init);
        if (n.id.type === 'Identifier') {
          use(spec, '');
          bindings.set(n.id.name, spec);
        } else if (n.id.type === 'ObjectPattern') {
          use(spec, '');
          for (const p of n.id.properties) {
            use(spec, p.type === 'Property' && !p.computed && p.key.type === 'Identifier' ? p.key.name : null);
          }
        } else use(spec, null);
        return;
      }
      case 'CallExpression': {
        if (handled.has(n)) return;
        const spec = requireSpec(n);
        if (spec === null) return;
        if (parent?.type === 'MemberExpression' && parent.object === n && !parent.computed) use(spec, parent.property.name);
        else if (parent?.type === 'CallExpression' && parent.callee === n) use(spec, 'default');
        else use(spec, null);
        return;
      }
      case 'ImportExpression':
        // ponytail: dynamic import is always ambiguous; follow `await import()` destructuring if real projects need it
        if (n.source.type === 'Literal') use(n.source.value, null);
        return;
    }
  });

  if (bindings.size) {
    walk(program, null, (n, parent) => {
      if (n.type !== 'Identifier' || !parent || !bindings.has(n.name)) return;
      const spec = bindings.get(n.name)!;
      if (parent.type === 'MemberExpression' && parent.object === n) return use(spec, parent.computed ? null : parent.property.name);
      if (parent.type === 'CallExpression' && parent.callee === n) return use(spec, 'default');
      if (parent.type === 'MemberExpression' && parent.property === n && !parent.computed) return;
      if (parent.type === 'ImportNamespaceSpecifier' || (parent.type === 'VariableDeclarator' && parent.id === n)) return;
      if (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent.type) && parent.key === n && !parent.computed && !parent.shorthand) return;
      if (parent.type === 'TSQualifiedName' || parent.type === 'TSTypeQuery') return;
      // ponytail: scope-unaware, a shadowing local with the same name reads as ambiguous; use oxc semantic analysis if it bites
      use(spec, null);
    });
  }
  return true;
}

export interface ScanResult {
  usage: UsageMap;
  unparsed: string[];
  /** Every scanned file plus template, style and root config files, for the "mentioned anywhere" check. */
  text: string;
}

export function scanProject(dir: string): ScanResult {
  const usage: UsageMap = new Map();
  const unparsed: string[] = [];
  const text: string[] = [];
  const rootConfigs = readdirSync(dir).filter((f) => ROOT_CONFIG.test(f));
  for (const f of new Set([...listFiles(dir), ...rootConfigs])) {
    const isSource = SOURCE.test(f) && !DECLARATION.test(f);
    if (!isSource && !TEXT.test(f) && !rootConfigs.includes(f)) continue;
    let code: string;
    try {
      code = readFileSync(join(dir, f), 'utf8');
    } catch {
      continue; // listed by git but deleted, or a directory
    }
    text.push(code);
    if (isSource && !scanSource(f, code, usage)) unparsed.push(f);
  }
  return { usage, unparsed, text: text.join('\n') };
}
```

- [ ] **Step 4: Testlerin geçtiğini gör**

Run: `node --test test/scan.test.ts`
Expected: PASS, 5 test (`packageOf`, `ESM imports`, `namespace import`, `require`, `parse error returns false`)

- [ ] **Step 5: Commit**

```bash
git add src/scan.ts test/scan.test.ts
git commit -m "feat: scan imports and requires per package"
```

---

### Task 3: Test fixture'ı

**Files:**
- Create: `test/make-fixture.sh`, `test/fixture/**` (script üretir)

- [ ] **Step 1: `test/make-fixture.sh` yaz**

Her paketin hangi kuralı sınadığı:

| paket | ne sınıyor | beklenen |
|---|---|---|
| unused-pkg | hiç kullanılmıyor | remove |
| tiny-utils | 2 export | inline, exports `[a, b]` |
| dyn-lib | `dyn[k]` | review, ambiguous |
| peer-core | peer-plugin'in peer'i | keep |
| peer-plugin | küçük, default | inline |
| native-addon | `build/addon.node` | keep |
| has-hook-dep → hooked | transitive postinstall | inline, `install-script`, transitive 1 |
| ghost-pkg | kurulu değil | inline, `not-installed` |
| config-only | sadece kaynakta string | keep |
| vue-only | sadece `.vue` içinde | keep |
| cli-tool (dev) | `bin` adı script'te | keep |
| lonely-dev (dev) | hiçbir yerde yok | review |
| @types/foo (dev) | tip paketi | raporda yok |
| src/broken.js | parse hatası | unparsed 1 |

```sh
#!/bin/sh
# Builds test/fixture. Run from the repo root.
set -e
F=test/fixture
rm -rf "$F" && mkdir -p "$F/src" "$F/node_modules"
pkg() { # pkg <name> <package.json body>
  mkdir -p "$F/node_modules/$1" && printf '%s\n' "$2" > "$F/node_modules/$1/package.json"
  printf 'module.exports = {};\n' > "$F/node_modules/$1/index.js"
}
cat > "$F/package.json" <<'JSON'
{
  "name": "fixture",
  "private": true,
  "scripts": { "build": "cli-tool-bin src" },
  "dependencies": {
    "unused-pkg": "1.0.0", "tiny-utils": "1.0.0", "dyn-lib": "1.0.0", "peer-core": "1.0.0",
    "peer-plugin": "1.0.0", "native-addon": "1.0.0", "has-hook-dep": "1.0.0", "ghost-pkg": "1.0.0",
    "config-only": "1.0.0", "vue-only": "1.0.0"
  },
  "devDependencies": { "cli-tool": "1.0.0", "lonely-dev": "1.0.0", "@types/foo": "1.0.0" }
}
JSON
pkg unused-pkg   '{ "name": "unused-pkg", "version": "1.0.0" }'
pkg tiny-utils   '{ "name": "tiny-utils", "version": "1.0.0" }'
pkg dyn-lib      '{ "name": "dyn-lib", "version": "1.0.0" }'
pkg peer-core    '{ "name": "peer-core", "version": "1.0.0" }'
pkg peer-plugin  '{ "name": "peer-plugin", "version": "1.0.0", "peerDependencies": { "peer-core": "1" } }'
pkg native-addon '{ "name": "native-addon", "version": "1.0.0" }'
mkdir -p "$F/node_modules/native-addon/build" && : > "$F/node_modules/native-addon/build/addon.node"
pkg has-hook-dep '{ "name": "has-hook-dep", "version": "1.0.0", "dependencies": { "hooked": "1" } }'
pkg hooked       '{ "name": "hooked", "version": "1.0.0", "scripts": { "postinstall": "node x.js" } }'
pkg config-only  '{ "name": "config-only", "version": "1.0.0" }'
pkg vue-only     '{ "name": "vue-only", "version": "1.0.0" }'
pkg cli-tool     '{ "name": "cli-tool", "version": "1.0.0", "bin": { "cli-tool-bin": "index.js" } }'
pkg lonely-dev   '{ "name": "lonely-dev", "version": "1.0.0" }'
pkg @types/foo   '{ "name": "@types/foo", "version": "1.0.0" }'
cat > "$F/src/index.ts" <<'TS'
import { a, b } from 'tiny-utils';
import * as dyn from 'dyn-lib';
import { core } from 'peer-core';
import plugin from 'peer-plugin';
import addon from 'native-addon';
import hook from 'has-hook-dep';
import ghost from 'ghost-pkg';
export const db = { client: 'config-only' };
export const run = (k: string) => dyn[k](a, b, core, plugin, addon, hook, ghost);
TS
printf '<script setup>\nimport x from "vue-only";\n</script>\n' > "$F/src/App.vue"
printf 'import {\n' > "$F/src/broken.js"
```

- [ ] **Step 2: Fixture'ı üret**

Run: `chmod +x test/make-fixture.sh && ./test/make-fixture.sh && find test/fixture -type f | wc -l`
Expected: `31`

- [ ] **Step 3: Fixture'ın git'te görünür olduğunu kontrol et**

Run: `git status --porcelain test/fixture | head -3`
Expected: `?? test/fixture/` (yok sayılmıyor; boş çıktı gelirse `.gitignore` yanlış, `/node_modules` sabitlenmiş olmalı)

- [ ] **Step 4: Commit**

```bash
git add test/make-fixture.sh test/fixture
git commit -m "test: fixture project covering every verdict rule"
```

---

### Task 4: Uçtan uca test (başarısız)

**Files:**
- Test: `test/analyze.test.ts`

- [ ] **Step 1: Testi yaz**

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parseRegistryDoc } from '../src/registry.ts';

const cli = (...args: string[]) =>
  spawnSync(process.execPath, ['src/cli.ts', 'analyze', 'test/fixture', ...args], { encoding: 'utf8' });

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
```

- [ ] **Step 2: Testin başarısız olduğunu gör**

Run: `node --test test/analyze.test.ts`
Expected: FAIL, `Cannot find module '.../src/registry.ts'`

(Commit Task 6'nın sonunda, testler geçince.)

---

### Task 5: deps, registry, score

**Files:**
- Create: `src/deps.ts`, `src/registry.ts`, `src/score.ts`

- [ ] **Step 1: `src/deps.ts` yaz**

Notlar:
- `resolvePackage` Node'un arama kuralı: `from` ve her üst dizinde `node_modules/<ad>`. `realpathSync` pnpm symlink'lerini açar; pnpm'de bir paketin bağımlılıkları `.pnpm/<x>/node_modules/` altında kardeş olarak durur ve bu arama onları bulur.
- `dirStats` iç içe `node_modules`'a girmez (onlar ayrı paket olarak sayılır), symlink izlemez.
- `infos` gerçek yola göre önbellek; aynı paket iki kez okunmaz.
- `@types/*` atlanır; hem dependencies hem devDependencies'te olan paket bir kez (runtime) sayılır.

```ts
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface PkgInfo {
  name: string;
  version: string;
  dir: string;
  ownSize: number;
  native: boolean;
  installScript: boolean;
  bins: string[];
  peerDeps: string[];
  deps: string[];
}

export interface DirectDep {
  name: string;
  dev: boolean;
  info: PkgInfo | null; // null: listed in package.json but not installed
  tree: Set<string>; // real paths of every transitive package, itself excluded
}

export interface DepsResult {
  direct: DirectDep[];
  infos: Map<string, PkgInfo>; // by real path
  peerNames: Set<string>; // every name some installed package lists in peerDependencies
}

export const readJson = (file: string): any => JSON.parse(readFileSync(file, 'utf8'));

/** Node's lookup: `node_modules/<name>` in `from` and each parent. Returns the real path (pnpm symlinks resolved). */
export function resolvePackage(name: string, from: string): string | null {
  for (let d = from; ; d = dirname(d)) {
    const candidate = join(d, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return realpathSync(candidate);
    if (dirname(d) === d) return null;
  }
}

function dirStats(dir: string, acc = { size: 0, native: false }): { size: number; native: boolean } {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue; // nested packages are counted on their own
    const p = join(dir, e.name);
    if (e.isDirectory()) dirStats(p, acc);
    else if (e.isFile()) {
      acc.size += lstatSync(p).size;
      if (e.name.endsWith('.node') || e.name === 'binding.gyp') acc.native = true;
    }
  }
  return acc;
}

function readInfo(dir: string, fallbackName: string): PkgInfo {
  const pkg = readJson(join(dir, 'package.json'));
  const name: string = pkg.name ?? fallbackName;
  const stats = dirStats(dir);
  const scripts = pkg.scripts ?? {};
  return {
    name,
    version: pkg.version ?? '0.0.0',
    dir,
    ownSize: stats.size,
    native: stats.native || pkg.gypfile === true,
    installScript: ['preinstall', 'install', 'postinstall'].some((k) => k in scripts),
    bins: typeof pkg.bin === 'string' ? [name.split('/').pop()!] : Object.keys(pkg.bin ?? {}),
    peerDeps: Object.keys(pkg.peerDependencies ?? {}),
    deps: [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.optionalDependencies ?? {})],
  };
}

export function collectDeps(root: string, pkg: any): DepsResult {
  const infos = new Map<string, PkgInfo>();
  const info = (dir: string, name: string): PkgInfo => {
    let i = infos.get(dir);
    if (!i) infos.set(dir, (i = readInfo(dir, name)));
    return i;
  };
  // ponytail: one walk per direct dependency, O(direct x tree); memoize subtrees if huge projects are slow
  const treeOf = (start: PkgInfo): Set<string> => {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      for (const d of cur.deps) {
        const dir = resolvePackage(d, cur.dir);
        if (!dir || dir === start.dir || seen.has(dir)) continue; // a missing optional dependency is normal
        seen.add(dir);
        stack.push(info(dir, d));
      }
    }
    return seen;
  };

  const direct: DirectDep[] = [];
  for (const [field, dev] of [['dependencies', false], ['devDependencies', true]] as const) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (name.startsWith('@types/') || direct.some((d) => d.name === name)) continue;
      const dir = resolvePackage(name, root);
      const i = dir ? info(dir, name) : null;
      direct.push({ name, dev, info: i, tree: i ? treeOf(i) : new Set() });
    }
  }
  const peerNames = new Set([...infos.values()].flatMap((i) => i.peerDeps));
  return { direct, infos, peerNames };
}
```

- [ ] **Step 2: `src/registry.ts` yaz**

`parseRegistryDoc` saf fonksiyon, testte sahte dokümanla sınanır. `fetchRegistry` en fazla 8 eşzamanlı istek atar; hata veya zaman aşımında o paket için `null` döner. `npm_config_registry` varsa o kullanılır (npx bunu `.npmrc`'den doldurur; özel registry kullananların paket adları public npm'e gitmez).

```ts
export interface RegistryInfo {
  maintainers: number;
  published: string | null; // when the installed version was published
  deprecated: boolean;
}

export function parseRegistryDoc(doc: any, version: string): RegistryInfo {
  return {
    maintainers: Array.isArray(doc.maintainers) ? doc.maintainers.length : 0,
    published: doc.time?.[version] ?? null,
    deprecated: Boolean(doc.versions?.[version]?.deprecated),
  };
}

/** null for a package whose request failed. Uses npm's configured registry when run through npx. */
export async function fetchRegistry(
  pkgs: { name: string; version: string }[],
  concurrency = 8,
): Promise<Map<string, RegistryInfo | null>> {
  const base = (process.env.npm_config_registry ?? 'https://registry.npmjs.org/').replace(/\/?$/, '/');
  const out = new Map<string, RegistryInfo | null>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < pkgs.length) {
      const { name, version } = pkgs[next++];
      try {
        const res = await fetch(base + name.replace('/', '%2F'), { signal: AbortSignal.timeout(10_000) });
        out.set(name, res.ok ? parseRegistryDoc(await res.json(), version) : null);
      } catch {
        out.set(name, null);
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return out;
}
```

- [ ] **Step 3: `src/score.ts` yaz**

Kural sırası spec'teki "score" bölümüyle aynı. `mentions` kelime sınırıyla arar: `ms` kelimesi `items` içinde eşleşmez, `'ms'` içinde eşleşir.

```ts
import type { Usage } from './scan.ts';

export type Verdict = 'remove' | 'inline' | 'review' | 'keep';

export interface ScoreInput {
  dev: boolean;
  usage: Usage | undefined; // undefined: never imported
  referenced: boolean; // name or bin mentioned in scripts, configs or any project file
  native: boolean;
  peer: boolean; // another installed package lists it in peerDependencies
  ownSize: number;
  transitive: number;
}

/** How easy it is to inline: 0-100. */
export function score(i: ScoreInput): number {
  // ponytail: rough heuristic, tune it against the README Results projects
  const exports = i.usage?.exports.size ?? 0;
  let s = 100
    - 8 * Math.max(0, exports - 1)
    - Math.min(40, 10 * Math.ceil(i.ownSize / 100_000))
    - Math.min(30, 3 * i.transitive);
  if (i.usage?.ambiguous) s = Math.min(s, 50);
  return Math.max(0, s);
}

export function verdict(i: ScoreInput): Verdict {
  if (i.peer) return 'keep';
  if (!i.usage) {
    if (i.referenced) return 'keep'; // a tool or plugin used by name, not by import
    return i.dev ? 'review' : 'remove'; // dev tools are often loaded by convention, so never claim them unused
  }
  if (i.native) return 'keep';
  if (i.usage.ambiguous) return 'review';
  const s = score(i);
  return s >= 70 ? 'inline' : s >= 40 ? 'review' : 'keep';
}

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True if any of `names` appears in `text` as a whole package or command name. */
export function mentions(text: string, names: string[]): boolean {
  return names.some((n) => new RegExp(`(?:^|[^\\w@.-])${escape(n)}(?:$|[^\\w-])`, 'm').test(text));
}

/** Short names tools accept in config, e.g. eslint-plugin-react is "react" in .eslintrc. */
export function aliases(name: string): string[] {
  const short = /^(?:(@[^/]+)\/)?(?:eslint-plugin|eslint-config|babel-plugin|babel-preset)(?:-(.+))?$/.exec(name);
  if (!short) return [];
  const [, scope, rest] = short;
  return [scope && rest ? `${scope}/${rest}` : scope ?? rest].filter(Boolean) as string[];
}
```

- [ ] **Step 4: Tip kontrolü**

Run: `npx tsc --noEmit`
Expected: çıktı yok, çıkış kodu 0

---

### Task 6: analyze, report, cli

**Files:**
- Create: `src/analyze.ts`, `src/report.ts`, `src/cli.ts`

- [ ] **Step 1: `src/analyze.ts` yaz**

Notlar:
- `text`, scan metni + bağımlılık listeleri çıkarılmış `package.json`. Böylece scripts ve `prettier`/`eslintConfig` alanları aranır ama her paket kendi `dependencies` satırı yüzünden "geçiyor" sayılmaz.
- `native` bütün ağaca bakar (`all.some`).
- Özet: REMOVE/INLINE paketlerinin dizinleri `gone`, diğerleri `kept`; `gone − kept` gerçekten silinecek olanlar.

```ts
import { join } from 'node:path';
import { scanProject } from './scan.ts';
import { collectDeps, readJson } from './deps.ts';
import { fetchRegistry } from './registry.ts';
import { aliases, mentions, score, verdict, type Verdict } from './score.ts';

export interface Row {
  name: string;
  dev: boolean;
  verdict: Verdict;
  score: number;
  exports: string[];
  ambiguous: boolean;
  transitiveCount: number;
  size: number; // itself plus its transitive packages
  ownSize: number;
  risk: string[];
}

export interface Summary {
  total: number;
  removable: number; // verdict remove or inline
  freedPackages: number; // packages that leave node_modules, shared ones excluded
  freedBytes: number;
  unparsed: number;
}

export interface Result {
  rows: Row[];
  summary: Summary;
  unparsed: string[];
}

const ORDER: Verdict[] = ['remove', 'inline', 'review', 'keep'];
const TWO_YEARS = 2 * 365 * 24 * 3600 * 1000;

export async function analyze(dir: string, offline: boolean): Promise<Result> {
  const pkg = readJson(join(dir, 'package.json'));
  const scan = scanProject(dir);
  const deps = collectDeps(dir, pkg);
  const registry = offline
    ? null
    : await fetchRegistry(deps.direct.filter((d) => d.info).map((d) => ({ name: d.name, version: d.info!.version })));

  // package.json minus the dependency lists still holds tool config ("prettier", "eslintConfig", scripts)
  const { dependencies, devDependencies, peerDependencies, optionalDependencies, ...pkgRest } = pkg;
  const text = `${scan.text}\n${JSON.stringify(pkgRest, null, 1)}`;

  const items = deps.direct.map((d) => {
    const all = d.info ? [d.info, ...[...d.tree].map((p) => deps.infos.get(p)!)] : [];
    const usage = scan.usage.get(d.name);
    const input = {
      dev: d.dev,
      usage,
      referenced: mentions(text, [d.name, ...aliases(d.name), ...(d.info?.bins ?? [])]),
      native: all.some((i) => i.native),
      peer: deps.peerNames.has(d.name),
      ownSize: d.info?.ownSize ?? 0,
      transitive: d.tree.size,
    };
    const risk: string[] = [];
    if (!d.info) risk.push('not-installed');
    if (all.some((i) => i.installScript)) risk.push('install-script');
    if (registry && d.info) {
      const r = registry.get(d.name);
      if (!r) risk.push('?');
      else {
        if (r.maintainers === 1) risk.push('1-maintainer');
        if (r.published && Date.now() - Date.parse(r.published) > TWO_YEARS) risk.push('stale');
        if (r.deprecated) risk.push('deprecated');
      }
    }
    const row: Row = {
      name: d.name,
      dev: d.dev,
      verdict: verdict(input),
      score: score(input),
      exports: [...(usage?.exports ?? [])].sort(),
      ambiguous: usage?.ambiguous ?? false,
      transitiveCount: d.tree.size,
      size: all.reduce((sum, i) => sum + i.ownSize, 0),
      ownSize: input.ownSize,
      risk,
    };
    return { row, dirs: all.map((i) => i.dir) };
  });

  const gone = new Set<string>();
  const kept = new Set<string>();
  for (const { row, dirs } of items) {
    for (const p of dirs) (row.verdict === 'remove' || row.verdict === 'inline' ? gone : kept).add(p);
  }
  const freed = [...gone].filter((p) => !kept.has(p));

  const rows = items
    .map((x) => x.row)
    .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || b.transitiveCount - a.transitiveCount || a.name.localeCompare(b.name));
  return {
    rows,
    summary: {
      total: rows.length,
      removable: rows.filter((r) => r.verdict === 'remove' || r.verdict === 'inline').length,
      freedPackages: freed.length,
      freedBytes: freed.reduce((sum, p) => sum + deps.infos.get(p)!.ownSize, 0),
      unparsed: scan.unparsed.length,
    },
    unparsed: scan.unparsed,
  };
}
```

- [ ] **Step 2: `src/report.ts` yaz**

`styleText` stdout bir TTY değilse rengi kendisi kapatır (Node ≥ 22.13), bu yüzden testlerde düz metin gelir.

```ts
import { styleText } from 'node:util';
import type { Result, Row } from './analyze.ts';
import type { Verdict } from './score.ts';

const LABEL: Record<Verdict, string> = { remove: 'REMOVE', inline: 'INLINE', review: 'REVIEW', keep: 'KEEP' };
const COLOR = { remove: 'red', inline: 'yellow', review: 'cyan', keep: 'dim' } as const;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function usageCell(r: Row): string {
  const n = r.exports.length;
  if (n === 0) return r.ambiguous ? '?' : '-';
  const names = r.exports.slice(0, 2).join(', ') + (n > 2 ? ', …' : '');
  return `${n}${r.ambiguous ? '+?' : ''} (${names})`;
}

export function renderTable(res: Result): string {
  const head = ['package', 'verdict', 'usage', 'transitive', 'size', 'risk'];
  const body = res.rows.map((r) => [
    r.name + (r.dev ? ' (dev)' : ''),
    LABEL[r.verdict],
    usageCell(r),
    String(r.transitiveCount),
    formatBytes(r.size),
    r.risk.join(' '),
  ]);
  const widths = head.map((h, c) => Math.max(h.length, ...body.map((row) => row[c].length)));
  const line = (cells: string[]): string => cells.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd();
  const lines = [
    styleText('bold', line(head)),
    ...body.map((cells, i) => {
      const v = res.rows[i].verdict;
      const padded = line(cells);
      const at = widths[0] + 2;
      return padded.slice(0, at) + styleText(COLOR[v], cells[1].padEnd(widths[1])) + padded.slice(at + widths[1]);
    }),
    '',
  ];
  const s = res.summary;
  if (s.removable === 0) lines.push('No dependency to remove or inline.');
  else {
    lines.push(`${s.removable}/${s.total} dependencies can be removed or inlined`);
    lines.push(styleText('bold', `→ ${s.freedPackages} fewer packages, ${formatBytes(s.freedBytes)} less.`));
  }
  return lines.join('\n');
}
```

- [ ] **Step 3: `src/cli.ts` yaz**

```ts
#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { analyze } from './analyze.ts';
import { renderTable } from './report.ts';

const HELP = `Usage: depless analyze [dir]

Shows what your code uses from each dependency, what each one pulls in,
its supply-chain risk, and whether you can remove or inline it.

Options:
  --json                          machine-readable output
  --offline                       skip the npm registry (no risk flags from it)
  --fail-on <remove|inline|none>  exit 1 when a dependency gets this verdict or a stronger one (default: inline)
  --verbose                       list files that could not be parsed
  -h, --help                      show this help`;

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        json: { type: 'boolean' },
        offline: { type: 'boolean' },
        'fail-on': { type: 'string', default: 'inline' },
        verbose: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    console.error(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  const [command, target = '.'] = positionals;
  if (command !== 'analyze') {
    console.error(HELP);
    return 2;
  }
  const failOn = values['fail-on'];
  if (!['remove', 'inline', 'none'].includes(failOn)) {
    console.error('--fail-on must be remove, inline or none');
    return 2;
  }
  const dir = resolve(target);
  if (!existsSync(join(dir, 'package.json'))) {
    console.error(`No package.json in ${dir}`);
    return 2;
  }
  if (!existsSync(join(dir, 'node_modules'))) {
    console.error(`No node_modules in ${dir}. Run npm install first.`);
    return 2;
  }

  const res = await analyze(dir, values.offline ?? false);
  console.log(values.json ? JSON.stringify({ packages: res.rows, summary: res.summary }, null, 2) : renderTable(res));
  if (res.unparsed.length) {
    const list = values.verbose ? `:\n  ${res.unparsed.join('\n  ')}` : ' (--verbose lists them)';
    console.error(`${res.unparsed.length} file${res.unparsed.length === 1 ? '' : 's'} could not be parsed${list}`);
  }
  const hit = res.rows.some((r) => r.verdict === 'remove' || (failOn === 'inline' && r.verdict === 'inline'));
  return failOn !== 'none' && hit ? 1 : 0;
}

main().then((code) => {
  process.exitCode = code;
});
```

- [ ] **Step 4: Bütün testlerin geçtiğini gör**

Run: `npm test`
Expected: PASS, 9 test, 0 fail

- [ ] **Step 5: Tabloya göz at**

Run: `node src/cli.ts analyze test/fixture --offline --fail-on none`
Expected (stderr'de ayrıca `1 file could not be parsed (--verbose lists them)`):

```
package           verdict  usage        transitive  size   risk
unused-pkg        REMOVE   -            0           66 B
has-hook-dep      INLINE   1 (default)  1           208 B  install-script
ghost-pkg         INLINE   1 (default)  0           0 B    not-installed
peer-plugin       INLINE   1 (default)  0           109 B
tiny-utils        INLINE   2 (a, b)     0           66 B
dyn-lib           REVIEW   ?            0           63 B
lonely-dev (dev)  REVIEW   -            0           66 B
cli-tool (dev)    KEEP     -            0           103 B
config-only       KEEP     -            0           67 B
native-addon      KEEP     1 (default)  0           68 B
peer-core         KEEP     1 (core)     0           65 B
vue-only          KEEP     -            0           64 B

5/12 dependencies can be removed or inlined
→ 5 fewer packages, 449 B less.
```

- [ ] **Step 6: Commit**

```bash
git add src test/analyze.test.ts
git commit -m "feat: depless analyze command"
```

---

### Task 7: Derleme ve paket içeriği

**Files:** değişiklik yok, sadece doğrulama

- [ ] **Step 1: Derle**

Run: `npm run build && ls dist`
Expected: `analyze.js cli.js deps.js registry.js report.js scan.js score.js`

- [ ] **Step 2: Derlenmiş CLI'ı çalıştır**

Run: `node dist/cli.js analyze test/fixture --offline --fail-on none | tail -2`
Expected:
```
5/12 dependencies can be removed or inlined
→ 5 fewer packages, 449 B less.
```

- [ ] **Step 3: Paketin içeriğini kontrol et**

Run: `npm pack --dry-run 2>&1 | grep -E "dist/|README|LICENSE|package.json|total files"`
Expected: sadece `dist/*.js`, `LICENSE`, `package.json` (README Task 8'de gelir); `src/`, `test/` yok. `dist/cli.js` ilk satırı `#!/usr/bin/env node` olmalı: `head -1 dist/cli.js`

- [ ] **Step 4: Yerel kurulumla dene**

Run: `npm pack && cd /private/tmp/claude-501/s/354594611969/scratchpad && rm -rf depless-try && mkdir depless-try && cd depless-try && npm init -y >/dev/null && npm i ~/Desktop/depless/depless-0.1.0.tgz >/dev/null && npx depless --help | head -1; cd ~/Desktop/depless && rm depless-0.1.0.tgz`
Expected: `Usage: depless analyze [dir]`

---

### Task 8: Gerçek projelerde kabul testi

**Files:**
- Create: `docs/real-world.md`

- [ ] **Step 1: 3 projeyi klonla ve kur** (scratchpad'de; `--ignore-scripts` ile install script'leri çalışmaz)

```bash
W=/private/tmp/claude-501/s/354594611969/scratchpad/oss && mkdir -p $W && cd $W
for r in typicode/json-server vercel/ms sindresorhus/got; do
  n=${r#*/}; [ -d $n ] || git clone -q --depth 1 https://github.com/$r
  (cd $n && npm install --ignore-scripts --no-audit --no-fund >/dev/null 2>&1)
done
```

Projelerden biri kurulmazsa (örn. pnpm workspace) yerine `chalk/chalk` veya `fastify/fastify-cli` kullan.

- [ ] **Step 2: Her birinde çalıştır**

Run: `W=/private/tmp/claude-501/s/354594611969/scratchpad/oss; for n in json-server ms got; do echo "== $n"; node ~/Desktop/depless/src/cli.ts analyze $W/$n --fail-on none; done`

- [ ] **Step 3: Her REMOVE satırını elle doğrula**

Her REMOVE paketi için (`W=/private/tmp/claude-501/s/354594611969/scratchpad/oss`):
Run: `grep -rn "<paket>" $W/<proje> --exclude-dir=node_modules --exclude=package-lock.json --exclude=pnpm-lock.yaml --exclude=yarn.lock | grep -v '"<paket>": "'`
Expected: çıktı yok (yalnızca package.json'daki bağımlılık satırı vardı). Çıktı varsa bu bir yanlış pozitif: o kullanım şeklini `test/scan.test.ts`'e başarısız test olarak ekle, `scan.ts` veya `score.ts`'i düzelt, testleri geçir, sonra devam et.

Bilinen sonuç: json-server'da `@tinyhttp/logger` REMOVE; prototipte elle doğrulandı, kaynakta hiç geçmiyor.

- [ ] **Step 4: Sonuçları `docs/real-world.md`'ye yaz**

Her proje için: tarih, commit (`git -C $W/<proje> rev-parse --short HEAD`), komut, tam tablo çıktısı, REMOVE doğrulamasında çalıştırılan grep ve sonucu.

- [ ] **Step 5: Commit**

```bash
git add docs/real-world.md src test
git commit -m "docs: real-world runs"
```

---

### Task 9: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: README yaz**

Bölümler, bu sırayla:
1. Başlık + tek cümle: "See what your code really uses from each dependency, and which ones you can remove or inline. No account, no model, no tokens."
2. Rozetler: npm sürümü, lisans.
3. **Try it:** `npx depless analyze`
4. Task 8'deki gerçek çıktılardan biri (json-server tablosu) kod bloğu olarak.
5. **Results:** Task 8'deki 3 proje, satır başına: proje, REMOVE sayısı, INLINE sayısı, "fewer packages / less" özeti, `docs/real-world.md`'ye link.
6. **Verdicts:** REMOVE / INLINE / REVIEW / KEEP ne demek (spec'teki kural listesinin kısa hali); puanın kaba bir sezgisel kural olduğu açıkça yazılı.
7. **Risk flags:** `install-script`, `1-maintainer`, `stale`, `deprecated`, `not-installed`, `?`.
8. **CI:** `npx depless analyze --fail-on remove` ve çıkış kodları 0/1/2.
9. **Privacy:** `--offline` dışında yalnızca paket adları registry'ye gider; `npm_config_registry`'ye uyulur.
10. **Limits:** tek paket (monorepo yok), `.vue/.svelte` içindeki import'lar parse edilmez (sadece ad araması), dinamik import belirsiz sayılır.
11. **Roadmap:** `depless record` / `depless gate` (ajanın yazdığı inline kodu kayıtlı davranışa karşı doğrulama), bir cümle.
12. License: MIT.

- [ ] **Step 2: Paket içeriğinde README'yi kontrol et**

Run: `npm pack --dry-run 2>&1 | grep README`
Expected: `README.md`

- [ ] **Step 3: Commit**

```bash
git add README.md
git commit -m "docs: README"
```

---

### Task 10: İsim, GitHub ve npm yayını (kullanıcı onayıyla)

Bu adımlar dışa dönük ve geri alınması zor; her birinden önce kullanıcıya sor.

- [ ] **Step 1: İsim seç**

Aday adların npm'de müsait olup olmadığını kontrol et: `for n in depless <aday2> <aday3>; do echo "$n: $(npm view $n name 2>&1 | head -1)"; done` (`E404` = boş). `depless` 2024-11-04'te yayından kaldırılmış bir ad, npm yeniden kullanıma izin vermeyebilir. Kullanıcıya 3 aday sun, seçtiğini `package.json` `name`/`bin`, README ve CLI yardım metnine uygula, testleri çalıştır, commit'le.

- [ ] **Step 2: GitHub'a push** (kullanıcı onayıyla)

```bash
gh repo create <ad> --public --source . --push --description "<README'deki tek cümle>"
gh repo edit --add-topic dependencies,supply-chain,npm,nodejs,cli,security,bundle-size
```

`package.json`'a `repository`, `homepage`, `bugs` alanlarını ekle, commit'le, push'la.

- [ ] **Step 3: npm girişi**

`npm login --auth-type=web` komutunu arka planda çalıştır, çıktıdaki `https://www.npmjs.com/login?...` linkini kullanıcıya ver; kullanıcı tarayıcıda onaylar. Doğrula: `npm whoami` kullanıcı adını basar.

- [ ] **Step 4: Yayınla**

Run: `npm publish --access public`
Expected: `+ <ad>@0.1.0`. `prepublishOnly` derler ve testleri çalıştırır; test başarısızsa yayın olmaz. Hesapta 2FA açıksa npm tek kullanımlık kod ister veya yine web onayı linki basar; linki kullanıcıya ilet.

- [ ] **Step 5: Yayından sonra dene**

Run: `cd /private/tmp/claude-501/s/354594611969/scratchpad && npx -y <ad>@0.1.0 analyze ~/Desktop/depless --offline --fail-on none | tail -2`
Expected: özet satırı basılır.
