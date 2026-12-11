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
