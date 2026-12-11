#!/bin/sh
# Builds test/fixture. Run from the repo root.
set -e
F=test/fixture
rm -rf "$F" && mkdir -p "$F/src" "$F/node_modules"
pkg() { # pkg <name> <package.json body>
  mkdir -p "$F/node_modules/$1" && printf '%s\n' "$2" > "$F/node_modules/$1/package.json"
  printf 'module.exports = {};\n' > "$F/node_modules/$1/index.js"
}
cat > "$F/package.json" <<'JSON'
{
  "name": "fixture",
  "private": true,
  "scripts": { "build": "cli-tool-bin src" },
  "dependencies": {
    "unused-pkg": "1.0.0", "tiny-utils": "1.0.0", "dyn-lib": "1.0.0", "peer-core": "1.0.0",
    "peer-plugin": "1.0.0", "native-addon": "1.0.0", "has-hook-dep": "1.0.0", "ghost-pkg": "1.0.0",
    "config-only": "1.0.0", "vue-only": "1.0.0"
  },
  "devDependencies": { "cli-tool": "1.0.0", "lonely-dev": "1.0.0", "@types/foo": "1.0.0" }
}
JSON
pkg unused-pkg   '{ "name": "unused-pkg", "version": "1.0.0" }'
pkg tiny-utils   '{ "name": "tiny-utils", "version": "1.0.0" }'
pkg dyn-lib      '{ "name": "dyn-lib", "version": "1.0.0" }'
pkg peer-core    '{ "name": "peer-core", "version": "1.0.0" }'
pkg peer-plugin  '{ "name": "peer-plugin", "version": "1.0.0", "peerDependencies": { "peer-core": "1" } }'
pkg native-addon '{ "name": "native-addon", "version": "1.0.0" }'
mkdir -p "$F/node_modules/native-addon/build" && : > "$F/node_modules/native-addon/build/addon.node"
pkg has-hook-dep '{ "name": "has-hook-dep", "version": "1.0.0", "dependencies": { "hooked": "1" } }'
pkg hooked       '{ "name": "hooked", "version": "1.0.0", "scripts": { "postinstall": "node x.js" } }'
pkg config-only  '{ "name": "config-only", "version": "1.0.0" }'
pkg vue-only     '{ "name": "vue-only", "version": "1.0.0" }'
pkg cli-tool     '{ "name": "cli-tool", "version": "1.0.0", "bin": { "cli-tool-bin": "index.js" } }'
pkg lonely-dev   '{ "name": "lonely-dev", "version": "1.0.0" }'
pkg @types/foo   '{ "name": "@types/foo", "version": "1.0.0" }'
cat > "$F/src/index.ts" <<'TS'
import { a, b } from 'tiny-utils';
import * as dyn from 'dyn-lib';
import { core } from 'peer-core';
import plugin from 'peer-plugin';
import addon from 'native-addon';
import hook from 'has-hook-dep';
import ghost from 'ghost-pkg';
export const db = { client: 'config-only' };
export const run = (k: string) => dyn[k](a, b, core, plugin, addon, hook, ghost);
TS
printf '<script setup>\nimport x from "vue-only";\n</script>\n' > "$F/src/App.vue"
printf 'import {\n' > "$F/src/broken.js"
