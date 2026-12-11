import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { analyze, type Row } from './analyze.ts';
import { readJson } from './deps.ts';
import { agentPrompt, uninstallArgs, uninstallCommand, type Pm } from './next.ts';

export interface FixOptions {
  yes: boolean;
  dryRun: boolean;
  inline: boolean;
  agent?: string; // claude or codex; the first one on PATH when unset
}

const AGENTS: Record<string, (prompt: string) => string[]> = {
  claude: (prompt) => ['-p', prompt, '--permission-mode', 'acceptEdits'],
  codex: (prompt) => ['exec', '--sandbox', 'workspace-write', prompt],
};

const WIN = process.platform === 'win32';
// shell only on Windows, where npm, pnpm, yarn and the agents are .cmd files; package names hold no shell characters
const run = (cmd: string, args: string[], cwd: string): SpawnSyncReturns<Buffer> =>
  spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: WIN });
const git = (cwd: string, ...args: string[]): string =>
  spawnSync('git', args, { cwd, encoding: 'utf8' }).stdout?.trim() ?? '';

function onPath(name: string): boolean {
  const exts = WIN ? ['.cmd', '.exe', ''] : [''];
  return (process.env.PATH ?? '').split(delimiter).some((d) => d && exts.some((e) => existsSync(join(d, name + e))));
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(question);
  rl.close();
  return /^y(es)?$/i.test(answer.trim());
}

/** The project's own checks: typecheck, then test. npm's placeholder test script does not count. */
function checks(dir: string): string[] {
  const scripts = readJson(join(dir, 'package.json')).scripts ?? {};
  return ['typecheck', 'test'].filter((s) => scripts[s] && !String(scripts[s]).includes('no test specified'));
}

export async function fix(dir: string, opts: FixOptions): Promise<number> {
  const first = await analyze(dir, true);
  const pm = first.nextSteps.packageManager;
  const remove = first.rows.filter((r) => r.verdict === 'remove');
  const inline = opts.inline ? first.rows.filter((r) => r.verdict === 'inline' && !r.risk.includes('not-installed')) : [];
  if (remove.length === 0 && inline.length === 0) {
    console.log(`Nothing to ${opts.inline ? 'remove or inline' : 'remove'}: every dependency is used or referenced.`);
    return 0;
  }

  let agent: string | undefined;
  let start = '';
  if (inline.length) {
    agent = opts.agent ?? Object.keys(AGENTS).find(onPath);
    if (!agent || !AGENTS[agent]) {
      console.error(`No coding agent found. Install Claude Code (claude) or Codex (codex), or pass --agent.`);
      return 2;
    }
    if (git(dir, 'rev-parse', '--is-inside-work-tree') !== 'true') {
      console.error('--inline needs a git repository, so every change can be rolled back.');
      return 2;
    }
    if (git(dir, 'status', '--porcelain') !== '') {
      console.error('You have uncommitted changes. Commit or stash them first, so --inline can roll back cleanly.');
      return 2;
    }
    start = git(dir, 'rev-parse', 'HEAD');
  }

  if (remove.length) console.log(`Remove, not imported or mentioned anywhere (${remove.length}): ${remove.map((r) => r.name).join(' ')}`);
  if (inline.length) {
    console.log(`Inline with ${agent} (${inline.length}): ${inline.map((r) => r.name).join(' ')}`);
    const checkList = checks(dir);
    console.log(checkList.length ? `Then run: ${checkList.map((s) => `${pm} run ${s}`).join(', ')}; roll back if any fails.` : 'No typecheck or test script: changes will be kept unverified.');
  } else console.log(`Will run: ${uninstallCommand(pm, remove.map((r) => r.name))}`);
  if (opts.dryRun) return 0;
  if (!opts.yes) {
    if (!process.stdin.isTTY) {
      console.error('Not a terminal, so depless cannot ask. Run with --yes to go ahead.');
      return 2;
    }
    if (!(await confirm('Proceed? [y/N] '))) return 0;
  }

  if (!inline.length) return run(pm, uninstallArgs(pm, remove.map((r) => r.name)), dir).status ?? 1;
  return inlineWithAgent(dir, pm, agent!, start, remove, inline);
}

async function inlineWithAgent(dir: string, pm: Pm, agent: string, start: string, remove: Row[], inline: Row[]): Promise<number> {
  const rollback = (why: string): number => {
    git(dir, 'reset', '--hard', start);
    git(dir, 'clean', '-fd'); // the tree was clean at start, so this only drops files created since
    run(pm, ['install'], dir);
    console.error(`\n${why} Rolled back every change and reinstalled the packages.`);
    return 1;
  };

  console.log(`\n→ ${agent} is writing local replacements…\n`);
  const prompt = agentPrompt(inline, pm, false);
  if ((run(agent, AGENTS[agent](prompt), dir).status ?? 1) !== 0) return rollback(`${agent} failed.`);

  // Uninstall only what the code no longer imports: a package the agent did not replace stays.
  const after = await analyze(dir, true);
  const importedNow = new Set(after.rows.filter((r) => r.imported).map((r) => r.name));
  const inlined = inline.filter((r) => !importedNow.has(r.name)).map((r) => r.name);
  const kept = inline.filter((r) => importedNow.has(r.name)).map((r) => r.name);
  const names = [...remove.map((r) => r.name), ...inlined];
  if (names.length && (run(pm, uninstallArgs(pm, names), dir).status ?? 1) !== 0) return rollback('Uninstall failed.');

  for (const script of checks(dir)) {
    console.log(`\n→ ${pm} run ${script}`);
    if ((run(pm, ['run', script], dir).status ?? 1) !== 0) return rollback(`"${script}" failed after the changes.`);
  }

  console.log('');
  if (remove.length) console.log(`Removed: ${remove.map((r) => r.name).join(' ')}`);
  if (inlined.length) console.log(`Inlined: ${inlined.join(' ')}`);
  if (kept.length) console.log(`Still imported, left installed: ${kept.join(' ')}`);
  console.log(`Nothing is committed. Review with: git diff ${start.slice(0, 7)}`);
  return 0;
}
