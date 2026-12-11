<h1 align="center">depless</h1>

<p align="center"><b>See what your code really uses from each dependency, what each one drags into <code>node_modules</code>, then remove or inline the ones you don't need.</b><br>No account, no model of its own, no tokens. Rolls back if your tests fail.</p>

<p align="center">
<a href="https://www.npmjs.com/package/depless"><img src="https://img.shields.io/npm/v/depless?style=flat&colorA=111111&colorB=2f7d4f&label=npm" alt="npm version"></a>
<a href="https://github.com/YusufStar/depless/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-111111?style=flat&colorA=111111&colorB=2f7d4f" alt="MIT license"></a>
<img src="https://img.shields.io/badge/node-%E2%89%A522.13-111111?style=flat&colorA=111111&colorB=2f7d4f" alt="Node 22.13 or newer">
<img src="https://img.shields.io/badge/runtime%20deps-1-111111?style=flat&colorA=111111&colorB=2f7d4f" alt="1 runtime dependency">
</p>

```sh
npx depless analyze          # what each dependency costs, and what to do about it
npx depless fix              # uninstall the ones nothing uses
npx depless fix --inline     # your coding agent replaces the small ones; rolled back if tests fail
```

Real output on [json-server](https://github.com/typicode/json-server) (shortened, [full run](docs/real-world.md#json-server)):

```
package             verdict  usage                   transitive  size     risk
@tinyhttp/logger    REMOVE   -                       3           697 KB
sirv                INLINE   1 (default)             3           66 KB    1-maintainer
dot-prop            INLINE   1 (setProperty)         2           602 KB   1-maintainer
chalk               INLINE   1 (default)             0           43 KB    1-maintainer
json5               INLINE   1 (default)             0           230 KB   stale
@tinyhttp/app       REVIEW   1 (App)                 19          444 KB
typescript (dev)    KEEP     -                       0           22.5 MB

14/21 dependencies can be removed or inlined
→ 27 fewer packages, 1.8 MB less.
```

`@tinyhttp/logger` is listed in json-server's `package.json` and imported nowhere. That took one command to find. The report ends with **Next steps**: the exact uninstall command for your package manager, and a prompt to paste into your coding agent for the INLINE ones.

## Why

Every dependency is code you ship and code that runs on `npm install`. Supply-chain attacks on npm are no longer rare, and most projects carry packages they use one function from, or none at all.

Coding agents made it cheap to replace a small dependency with a few lines of your own. The hard part is knowing **which** ones are worth it. `depless` answers that from your actual code:

- **What you use.** Every `import`, `require`, namespace access and subpath import is parsed, so `lodash` shows up as the 4 functions you call, not as 1.4 MB.
- **What it costs.** Transitive packages and disk size for each dependency, with shared packages counted once.
- **What it risks.** Install scripts anywhere in its tree, single maintainers, stale or deprecated versions.
- **What to do.** A verdict per dependency, sorted so the biggest wins come first.

## Fix

### Remove what nothing uses

```sh
npx depless fix             # lists the REMOVE packages, asks, then uninstalls them
npx depless fix --yes       # no question
npx depless fix --dry-run   # show what would run, change nothing
```

It uses your package manager (npm, pnpm, yarn or bun, from `packageManager` or your lockfile) and touches nothing but the REMOVE packages.

### Inline the small ones with your coding agent

```sh
npx depless fix --inline                 # uses claude, or codex if claude is not installed
npx depless fix --inline --agent codex
```

1. Checks that you are in a git repository with no uncommitted changes, so every step can be undone.
2. Hands the INLINE packages, and exactly what your code uses from each, to your coding agent ([Claude Code](https://claude.com/claude-code) or [Codex](https://github.com/openai/codex)), which writes local replacements.
3. Scans again and uninstalls only the packages your code no longer imports. A package the agent did not replace stays installed.
4. Runs your `typecheck` and `test` scripts. **If one fails, every change is rolled back** and your packages are reinstalled.
5. Leaves the result uncommitted: review it with `git diff`, commit it yourself.

depless has no model and needs no account: the code is written by the agent you already use, and your own tests are the safety net. Example run on a small project using `ms` and `escape-html`:

```
Remove, not imported or mentioned anywhere (1): is-number
Inline with claude (2): escape-html ms
Then run: npm run test; roll back if any fails.

→ claude is writing local replacements…
→ npm run test
✔ cacheFor
✔ safe

Removed: is-number
Inlined: escape-html ms
Nothing is committed. Review with: git diff 3b06061
```

## Install

Nothing to install:

```sh
npx depless analyze            # current directory
npx depless analyze ./my-app   # another project
```

Or add it to a project:

```sh
npm install --save-dev depless
```

Requires Node.js 22.13 or newer and an installed `node_modules` (npm, pnpm, yarn and bun all work).

## Verdicts

| Verdict | Meaning |
|---|---|
| **REMOVE** | Not imported anywhere, and its name appears in no script, config or project file. |
| **INLINE** | You use a small surface of a small package. A few lines of your own code can replace it. |
| **REVIEW** | Worth a look: a large package used lightly, a dynamic access depless cannot follow, or a dev dependency nothing seems to use. |
| **KEEP** | Native code in its tree, a peer of another installed package (react, typescript), a tool used by name, or too big to inline. |

How the verdict is chosen, in order:

1. A peer dependency of another installed package is **KEEP**.
2. Not imported: **KEEP** if its name or command is mentioned in your scripts, config files or source; **REVIEW** for a dev dependency (dev tools often load by convention); otherwise **REMOVE**.
3. Native code anywhere in its tree is **KEEP**.
4. Dynamic or whole-object access (`ns[key]`, `export *`, side-effect import) is **REVIEW**.
5. Otherwise an ease score from 0 to 100: −8 per export used beyond the first, −10 per 100 KB of its own size (at most −40), −3 per transitive package (at most −30). **INLINE** at 70 or more, **REVIEW** from 40, **KEEP** below.

The score is a rough heuristic, tuned on the projects in [docs/real-world.md](docs/real-world.md). REMOVE is the verdict depless is strict about: a REMOVE you can disprove is a bug, please [open an issue](https://github.com/YusufStar/depless/issues).

## Risk flags

| Flag | Meaning |
|---|---|
| `install-script` | The package or one of its transitive packages runs `preinstall`, `install` or `postinstall`. |
| `1-maintainer` | One person can publish a new version. |
| `stale` | The installed version is more than two years old. |
| `deprecated` | The installed version is marked deprecated on npm. |
| `not-installed` | Listed in `package.json` but missing from `node_modules`. |
| `?` | The registry request failed. |

## Options

```
depless analyze [dir]
  --json                          machine-readable output
  --offline                       skip the npm registry (no 1-maintainer, stale or deprecated flags)
  --fail-on <remove|inline|none>  exit 1 when a dependency gets this verdict or a stronger one (default: inline)
  --verbose                       list files that could not be parsed

depless fix [dir]
  --inline                        also replace INLINE packages with your coding agent, checked by your tests
  --agent <claude|codex>          which agent (default: the first one installed)
  --yes                           do not ask before changing anything
  --dry-run                       print what would happen, change nothing
```

### In CI

```sh
npx depless analyze --fail-on remove
```

| Exit code | Meaning |
|---|---|
| `0` | Nothing at or above the `--fail-on` level. |
| `1` | At least one dependency at or above it. |
| `2` | Usage error: no `package.json`, or `node_modules` not installed. |

### JSON

`--json` prints `{ "packages": [...], "summary": {...}, "nextSteps": {...} }`. Each package has `name`, `dev`, `verdict`, `score`, `exports`, `ambiguous`, `imported`, `transitiveCount`, `size`, `ownSize` and `risk`. The summary has `total`, `removable`, `freedPackages`, `freedBytes` and `unparsed`. `nextSteps` has `packageManager`, `remove` (the uninstall command) and `inlinePrompt` (the prompt for your agent).

## Results

Run on popular projects, with every REMOVE checked by hand. Full output, commits and commands in [docs/real-world.md](docs/real-world.md).

| Project | REMOVE | INLINE | If applied |
|---|---|---|---|
| [json-server](docs/real-world.md#json-server) | 1 (`@tinyhttp/logger`, confirmed unused) | 13 | 27 fewer packages, 1.8 MB less |
| [got](docs/real-world.md#got) | 0 | 12 | 11 fewer packages, 252 KB less |
| [ms](docs/real-world.md#ms) | 0 | 0 | all dependencies are dev tools |

## Privacy

depless reads your project on your machine. The only network traffic is one request per direct dependency to the npm registry, carrying nothing but the package name. It uses the registry npm is configured with (`npm_config_registry`), so private registries stay private. `--offline` turns the requests off. `depless fix` makes no registry requests itself; `--inline` runs your coding agent, which follows its own settings.

## Limits

- One package at a time. In a workspace or monorepo, run it in each package: it follows imports that leave the package (relative paths and tsconfig `paths`, such as a worker importing `@/lib/...` from a web app) and uses the workspace's package manager.
- Imports inside `.vue`, `.svelte` and `.astro` files are not parsed. A package used only there is found by name and kept, never marked REMOVE.
- Dynamic `import()` counts as ambiguous usage.
- `@types/*` packages are left out: they hold no runtime code.

## How it works

1. Lists your source files with `git ls-files` (so `.gitignore` is respected) and parses each one with [oxc-parser](https://oxc.rs).
2. Records every package import, the names used from it, and any access it cannot follow.
3. Walks `node_modules` with Node's own resolution rules (pnpm symlinks included) to build each dependency's transitive tree, size, native and install-script facts.
4. Asks the registry for maintainers, publish date and deprecation, eight requests at a time.
5. Scores, sorts and prints.

depless has one runtime dependency: the parser.

## Roadmap

`depless record` and `depless gate`: record how your app really calls a dependency, then replay every recorded call against the inlined code, so `--inline` is checked by behavior and not only by your tests.

## Contributing

```sh
git clone https://github.com/YusufStar/depless && cd depless
npm install
npm test                                       # node:test, no network, no real agent
node src/cli.ts analyze test/fixture --offline # run from source
```

A false REMOVE is the most valuable bug report: include the import or config that depless missed.

## License

[MIT](LICENSE)
