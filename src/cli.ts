#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { analyze } from './analyze.ts';
import { renderTable } from './report.ts';
import { fix } from './fix.ts';

const HELP = `Usage:
  depless analyze [dir]   what each dependency costs, and what to do about it
  depless fix [dir]       uninstall the dependencies analyze marks REMOVE (and inline the INLINE ones with --inline)

Options for analyze:
  --json                          machine-readable output
  --offline                       skip the npm registry (no risk flags from it)
  --fail-on <remove|inline|none>  exit 1 when a dependency gets this verdict or a stronger one (default: inline)
  --verbose                       list files that could not be parsed

Options for fix:
  --inline                        also replace INLINE packages: your coding agent (claude or codex)
                                  writes local code, then your typecheck and test scripts run, and
                                  every change is rolled back if one fails (needs a clean git tree)
  --agent <claude|codex>          which agent to use (default: the first one installed)
  --yes                           do not ask before changing anything
  --dry-run                       print what would happen, change nothing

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
        yes: { type: 'boolean', short: 'y' },
        'dry-run': { type: 'boolean' },
        inline: { type: 'boolean' },
        agent: { type: 'string' },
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
  if (command === 'fix') {
    return fix(dir, { yes: values.yes ?? false, dryRun: values['dry-run'] ?? false, inline: values.inline ?? false, agent: values.agent });
  }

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
