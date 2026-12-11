#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { analyze } from './analyze.ts';
import { renderTable } from './report.ts';
import { uninstallArgs } from './next.ts';

const HELP = `Usage:
  depless analyze [dir]   what each dependency costs, and what to do about it
  depless fix [dir]       uninstall the dependencies analyze marks REMOVE

Options for analyze:
  --json                          machine-readable output
  --offline                       skip the npm registry (no risk flags from it)
  --fail-on <remove|inline|none>  exit 1 when a dependency gets this verdict or a stronger one (default: inline)
  --verbose                       list files that could not be parsed

Options for fix:
  --yes                           do not ask before uninstalling
  --dry-run                       print what would run, change nothing

  -h, --help                      show this help`;

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

async function fix(dir: string, yes: boolean, dryRun: boolean): Promise<number> {
  const res = await analyze(dir, true);
  const names = res.rows.filter((r) => r.verdict === 'remove').map((r) => r.name);
  if (names.length === 0) {
    console.log('Nothing to remove: every dependency is used or referenced.');
    return 0;
  }
  console.log(`Not imported or mentioned anywhere in this project (${names.length}):`);
  for (const n of names) console.log(`  ${n}`);
  console.log(`\nWill run: ${res.nextSteps.remove}`);
  if (dryRun) return 0;
  if (!yes) {
    if (!process.stdin.isTTY) {
      console.error('Not a terminal, so depless cannot ask. Run with --yes to uninstall.');
      return 2;
    }
    if (!(await confirm('Proceed? [y/N] '))) return 0;
  }
  const pm = res.nextSteps.packageManager;
  // shell only on Windows, where npm/pnpm/yarn are .cmd files; package names hold no shell characters
  const run = spawnSync(pm, uninstallArgs(pm, names), { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  return run.status ?? 1;
}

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
        yes: { type: 'boolean', short: 'y' },
        'dry-run': { type: 'boolean' },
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
  if (command !== 'analyze' && command !== 'fix') {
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
  if (command === 'fix') return fix(dir, values.yes ?? false, values['dry-run'] ?? false);

  const res = await analyze(dir, values.offline ?? false);
  console.log(
    values.json
      ? JSON.stringify({ packages: res.rows, summary: res.summary, nextSteps: res.nextSteps }, null, 2)
      : renderTable(res),
  );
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
