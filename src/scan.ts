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
