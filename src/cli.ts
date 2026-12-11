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
