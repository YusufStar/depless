# Real-world runs

Each project was cloned at the commit shown, installed with `npm install --ignore-scripts`, and analyzed with the registry enabled on 2026-12-11:

```sh
npx depless analyze <project> --fail-on none
```

Every REMOVE verdict was checked by hand with:

```sh
grep -rn "<package>" <project> --exclude-dir=node_modules --exclude=package-lock.json --exclude=pnpm-lock.yaml --exclude=yarn.lock | grep -v '"<package>": "'
```

No output means the package appears nowhere except its own line in `package.json`.

## json-server

[typicode/json-server](https://github.com/typicode/json-server) at `89a34a4`. Result: 1 REMOVE (`@tinyhttp/logger`, verified unused), 13 INLINE.

```
package             verdict  usage                   transitive  size     risk
@tinyhttp/logger    REMOVE   -                       3           697 KB
tempy (dev)         INLINE   1 (temporaryDirectory)  6           379 KB   1-maintainer
sirv                INLINE   1 (default)             3           66 KB    1-maintainer
sort-on             INLINE   1 (default)             3           610 KB   1-maintainer
dot-prop            INLINE   1 (setProperty)         2           602 KB   1-maintainer
@tinyhttp/cors      INLINE   1 (cors)                1           16 KB    stale
chokidar            INLINE   1 (watch)               1           106 KB   1-maintainer
lowdb               INLINE   3 (Low, Memory, …)      1           29 KB    1-maintainer stale
chalk               INLINE   1 (default)             0           43 KB    1-maintainer
eta                 INLINE   1 (Eta)                 0           205 KB
get-port (dev)      INLINE   1 (default)             0           14 KB    1-maintainer
inflection          INLINE   1 (default)             0           88 KB
json5               INLINE   1 (default)             0           230 KB   stale
milliparsec         INLINE   1 (json)                0           15 KB    1-maintainer
concurrently (dev)  REVIEW   -                       24          5.5 MB
@tinyhttp/app       REVIEW   1 (App)                 19          444 KB
oxfmt (dev)         KEEP     -                       2           14.9 MB  1-maintainer
oxlint (dev)        KEEP     -                       1           15.1 MB  1-maintainer
type-fest (dev)     KEEP     -                       1           569 KB   1-maintainer
husky (dev)         KEEP     -                       0           4 KB     1-maintainer stale
typescript (dev)    KEEP     -                       0           22.5 MB

14/21 dependencies can be removed or inlined
→ 27 fewer packages, 1.8 MB less.
```

## ms

[vercel/ms](https://github.com/vercel/ms) at `4ff48ce`. Result: nothing to remove or inline: every dependency is a dev tool.

```
package                               verdict  usage                    transitive  size     risk
jest (dev)                            KEEP     -                        425         75.0 MB
@jest/globals (dev)                   KEEP     3 (describe, expect, …)  197         32.1 MB
@arethetypeswrong/cli (dev)           KEEP     -                        57          33.3 MB  1-maintainer
lint-staged (dev)                     KEEP     -                        46          2.2 MB
@edge-runtime/jest-environment (dev)  KEEP     -                        45          5.7 MB   1-maintainer stale
tsdown (dev)                          KEEP     1 (defineConfig)         42          30.7 MB
ts-jest (dev)                         KEEP     -                        16          2.4 MB
@biomejs/biome (dev)                  KEEP     -                        1           34.3 MB
husky (dev)                           KEEP     -                        0           4 KB     1-maintainer stale
typescript (dev)                      KEEP     -                        0           21.8 MB

No dependency to remove or inline.
```

## got

[sindresorhus/got](https://github.com/sindresorhus/got) at `25cb4bf`. Result: 0 REMOVE, 12 INLINE.

```
package                       verdict  usage                                     transitive  size      risk
@sinonjs/fake-timers (dev)    INLINE   1 (default)                               2           258 KB
delay (dev)                   INLINE   1 (default)                               2           30 KB     1-maintainer
get-stream (dev)              INLINE   1 (default)                               2           50 KB     stale
decompress-response           INLINE   1 (default)                               1           12 KB     1-maintainer
responselike                  INLINE   1 (default)                               1           9 KB      1-maintainer
@hapi/bourne (dev)            INLINE   1 (parse)                                 0           9 KB
byte-counter                  INLINE   1 (byteLength)                            0           8 KB      1-maintainer
chunk-data                    INLINE   2 (chunk, chunkFromAsync)                 0           15 KB     1-maintainer
expect-type (dev)             INLINE   1 (expectTypeOf)                          0           135 KB    1-maintainer
lowercase-keys                INLINE   1 (default)                               0           5 KB      1-maintainer
slow-stream (dev)             INLINE   1 (default)                               0           14 KB     1-maintainer stale deprecated
uint8array-extras             INLINE   3 (concatUint8Arrays, stringToBase64, …)  0           30 KB     1-maintainer
express (dev)                 REVIEW   1 (default)                               64          2.3 MB
request (dev)                 REVIEW   1 (default)                               46          4.0 MB    stale deprecated
body-parser (dev)             REVIEW   1 (default)                               39          1.8 MB
then-busboy (dev)             REVIEW   3 (Body, isBodyFile, …)                   17          3.4 MB    1-maintainer stale
cacheable-request             REVIEW   2 (CacheError, default)                   11          355 KB
create-cert (dev)             REVIEW   1 (default)                               10          410 KB    1-maintainer stale
readable-stream (dev)         REVIEW   1 (Readable)                              9           719 KB
tempy (dev)                   REVIEW   2 (temporaryDirectory, temporaryFile)     6           379 KB    1-maintainer
node-fetch (dev)              REVIEW   2 (FormData, default)                     5           8.8 MB    stale
tough-cookie (dev)            REVIEW   1 (CookieJar)                             2           4.4 MB
@sindresorhus/is              REVIEW   3 (assert, default, …)                    0           120 KB    1-maintainer
quick-lru (dev)               REVIEW   ?                                         0           20 KB     1-maintainer
xo (dev)                      KEEP     -                                         379         101.1 MB  1-maintainer
np (dev)                      KEEP     -                                         355         36.7 MB
create-test-server (dev)      KEEP     -                                         79          2.8 MB    1-maintainer stale
c8 (dev)                      KEEP     -                                         55          8.6 MB
del-cli (dev)                 KEEP     -                                         30          1.2 MB    1-maintainer
axios (dev)                   KEEP     -                                         25          2.9 MB    1-maintainer
pem (dev)                     KEEP     1 (default)                               8           394 KB    stale
sinon (dev)                   KEEP     2 (createSandbox, default)                6           3.4 MB
tsx (dev)                     KEEP     -                                         3           10.8 MB   install-script 1-maintainer
keyv                          KEEP     -                                         1           123 KB
type-fest                     KEEP     -                                         1           569 KB    1-maintainer
@sindresorhus/tsconfig (dev)  KEEP     -                                         0           3 KB      1-maintainer
bluebird (dev)                KEEP     -                                         0           618 KB    1-maintainer stale
typescript (dev)              KEEP     -                                         0           23.2 MB

12/38 dependencies can be removed or inlined
→ 11 fewer packages, 252 KB less.
```

## json-server: REMOVE check

```sh
$ grep -rn "@tinyhttp/logger" json-server --exclude-dir=node_modules --exclude=package-lock.json --exclude=pnpm-lock.yaml --exclude=yarn.lock | grep -v '"@tinyhttp/logger": "'
(no output)
```
