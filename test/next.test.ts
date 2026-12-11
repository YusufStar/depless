import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectPm, uninstallArgs, agentPrompt } from '../src/next.ts';

function project(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'depless-'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
  return dir;
}

test('detectPm', () => {
  assert.equal(detectPm(project({ 'package.json': '{}' })), 'npm');
  assert.equal(detectPm(project({ 'package.json': '{}', 'pnpm-lock.yaml': '' })), 'pnpm');
  assert.equal(detectPm(project({ 'package.json': '{}', 'yarn.lock': '' })), 'yarn');
  assert.equal(detectPm(project({ 'package.json': '{}', 'bun.lock': '' })), 'bun');
  assert.equal(detectPm(project({ 'package.json': '{"packageManager":"pnpm@9.1.0"}', 'package-lock.json': '' })), 'pnpm');
});

test('uninstallArgs', () => {
  assert.deepEqual(uninstallArgs('npm', ['a', '@s/b']), ['uninstall', 'a', '@s/b']);
  assert.deepEqual(uninstallArgs('pnpm', ['a']), ['remove', 'a']);
  assert.deepEqual(uninstallArgs('yarn', ['a']), ['remove', 'a']);
  assert.deepEqual(uninstallArgs('bun', ['a']), ['remove', 'a']);
});

test('agentPrompt lists each package with what is used', () => {
  const p = agentPrompt([
    { name: 'clsx', exports: ['clsx'] },
    { name: 'blurhash', exports: ['decode', 'encode'] },
  ], 'npm');
  assert.match(p, /clsx: clsx/);
  assert.match(p, /blurhash: decode, encode/);
  assert.match(p, /npm uninstall clsx blurhash/);
  assert.match(p, /same behavior/i);
});
