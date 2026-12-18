import assert from 'node:assert/strict';
import { readFileSync, realpathSync } from 'node:fs';
import { test } from 'node:test';

const file = (path: string) => new URL(path, import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(file(path), 'utf8'));

test('keeps the core and desktop release versions aligned', () => {
  const desktop = json('../package.json');
  const core = json('../node_modules/@npm-safe/core/package.json');
  assert.equal(core.name, '@npm-safe/core');
  assert.equal(realpathSync(file('../node_modules/@npm-safe/core')), realpathSync(file('../../npm-store')));
  assert.equal(desktop.version, core.version);
  assert.equal(json('../neutralino.config.json').version, desktop.version);
});
