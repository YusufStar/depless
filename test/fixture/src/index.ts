import { a, b } from 'tiny-utils';
import * as dyn from 'dyn-lib';
import { core } from 'peer-core';
import plugin from 'peer-plugin';
import addon from 'native-addon';
import hook from 'has-hook-dep';
import ghost from 'ghost-pkg';
export const db = { client: 'config-only' };
export const run = (k: string) => dyn[k](a, b, core, plugin, addon, hook, ghost);
