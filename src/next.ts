import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './deps.ts';

export type Pm = 'npm' | 'pnpm' | 'yarn' | 'bun';

/** The package manager the project uses: `packageManager` field first, then its lockfile, npm by default. */
export function detectPm(dir: string): Pm {
  const declared = String(readJson(join(dir, 'package.json')).packageManager ?? '').split('@')[0];
  if (declared === 'pnpm' || declared === 'yarn' || declared === 'bun' || declared === 'npm') return declared;
  if (existsSync(join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(join(dir, 'yarn.lock'))) return 'yarn';
  if (existsSync(join(dir, 'bun.lock')) || existsSync(join(dir, 'bun.lockb'))) return 'bun';
  return 'npm';
}

export const uninstallArgs = (pm: Pm, names: string[]): string[] => [pm === 'npm' ? 'uninstall' : 'remove', ...names];

export const uninstallCommand = (pm: Pm, names: string[]): string => [pm, ...uninstallArgs(pm, names)].join(' ');

/** A prompt to paste into a coding agent, to replace small dependencies with local code. */
export function agentPrompt(pkgs: { name: string; exports: string[] }[], pm: Pm, finish = true): string {
  const lines = [
    'Replace these dependencies with small local functions in this codebase.',
    'Each line is a package and what the code uses from it:',
    ...pkgs.map((p) => `- ${p.name}: ${p.exports.join(', ')}`),
    'Keep the same behavior for every input the code passes, including edge cases and errors.',
  ];
  if (finish) lines.push(`Then run \`${uninstallCommand(pm, pkgs.map((p) => p.name))}\` and the test suite.`);
  else lines.push('Change only the source code: do not install or uninstall packages, do not commit.');
  return lines.join('\n');
}
