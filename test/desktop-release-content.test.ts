import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { copyRuntimeCore, verifyReleaseContents } from '../scripts/release-content.mjs';

const require = createRequire(import.meta.url);
const { archiveFolder, extract } = createRequire(require.resolve('@neutralinojs/neu'))('zip-lib');
const profile = 'C:\\Users\\fixture developer';
function temporary(t: TestContext) {
  // macOS exposes /private/var through /var. zip-lib compares extracted paths
  // against the real target, so start the fixture below the same physical root.
  const root = mkdtempSync(join(realpathSync.native(tmpdir()), 'npm-safe-release-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function write(root: string, file: string, content: string | Buffer) {
  const target = join(root, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

test('ships the runtime and native binding without build-machine install state in the extracted ZIP', async t => {
  const root = temporary(t), source = join(root, 'pnpm deploy'), app = join(root, 'app');
  const target = join(app, 'runtime/core'), zip = join(root, 'package.zip'), unpacked = join(root, '验收 app');
  const omitted = ['pnpm-lock.yaml', 'node_modules/.modules.yaml', 'node_modules/.pnpm-workspace-state-v1.json',
    'node_modules/.pnpm-workspace-state-v2.json', 'node_modules/.pnpm/lock.yaml', 'node_modules/.package-lock.json'];
  for (const file of omitted) write(source, file, JSON.stringify({ storeDir: profile, virtualStoreDir: source }));
  const keep = ['package.json', 'dist/index.js', 'node_modules/demo/package.json', 'node_modules/demo/LICENSE',
    'node_modules/better-sqlite3/build/Release/better_sqlite3.node'];
  for (const file of keep) write(source, file, 'fixture ' + file);
  copyRuntimeCore(source, target);
  await archiveFolder(app, zip, { followSymlinks: true });
  await extract(zip, unpacked);
  const installed = join(unpacked, 'runtime/core');
  for (const file of omitted) {
    assert.equal(existsSync(join(installed, file)), false, file);
    assert.ok(existsSync(join(source, file)), 'the staging filter must leave its input intact');
  }
  for (const file of keep) assert.deepEqual(readFileSync(join(installed, file)), readFileSync(join(source, file)));
  verifyReleaseContents(unpacked, [profile, root]);
});

test('fails a release on leaked install state or local config regardless of content', t => {
  for (const file of ['node_modules/.modules.yaml', 'node_modules/.pnpm-workspace-state-v1.json',
    'node_modules/.pnpm/lock.yaml', '.npmrc', '.env.local', '.npm-safe/llm.json']) {
    const root = temporary(t);
    write(root, 'runtime/core/' + file, 'private-setting-value');
    assert.throws(() => verifyReleaseContents(root, []), (error: Error) =>
      error.message.includes('Local configuration or install state') && !error.message.includes('private-setting-value'));
  }
});

test('rejects machine paths in JSON, shell shims and binary resources without echoing them', t => {
  const root = temporary(t);
  for (const content of [profile, JSON.stringify({ path: profile }), profile.replaceAll('\\', '/'),
    encodeURI(profile.replaceAll('\\', '/')), Buffer.from(profile, 'utf16le'), '/home/fixture/build/runtime']) {
    write(root, 'runtime/info', content);
    assert.throws(() => verifyReleaseContents(root, [profile, '/home/fixture/build']),
      { message: 'Machine-specific path in release: runtime/info' });
  }
});
