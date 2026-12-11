import { join } from 'node:path';
import { scanProject } from './scan.ts';
import { collectDeps, readJson } from './deps.ts';
import { fetchRegistry } from './registry.ts';
import { aliases, mentions, score, verdict, type Verdict } from './score.ts';
import { agentPrompt, detectPm, uninstallCommand, type Pm } from './next.ts';

export interface Row {
  name: string;
  dev: boolean;
  verdict: Verdict;
  score: number;
  exports: string[];
  ambiguous: boolean;
  imported: boolean; // imported or required anywhere in the source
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

export interface NextSteps {
  packageManager: Pm;
  remove: string | null; // uninstall command for every REMOVE
  inlinePrompt: string | null; // prompt for a coding agent, for every installed INLINE
}

export interface Result {
  rows: Row[];
  summary: Summary;
  nextSteps: NextSteps;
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
      imported: usage !== undefined,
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
  const pm = detectPm(dir);
  const toRemove = rows.filter((r) => r.verdict === 'remove').map((r) => r.name);
  const toInline = rows.filter((r) => r.verdict === 'inline' && !r.risk.includes('not-installed'));
  return {
    rows,
    nextSteps: {
      packageManager: pm,
      remove: toRemove.length ? uninstallCommand(pm, toRemove) : null,
      inlinePrompt: toInline.length ? agentPrompt(toInline, pm) : null,
    },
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
