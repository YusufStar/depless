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
