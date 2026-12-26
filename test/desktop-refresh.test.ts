import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Exercise the shipped pipe and real SDK initialization. Only the refresh
// calls are scripted, so a rejected operation cannot reach a registry.
const preload = `
  import { NpmSafeEngine } from ${JSON.stringify(import.meta.resolve('@npm-safe/core'))};
  globalThis.fetch = () => { throw new Error('Unexpected network request'); };
  for (const method of ['refreshPackage', 'refreshAll']) {
    let call = 0;
    NpmSafeEngine.prototype[method] = function (...args) {
      if (method === 'refreshPackage' ? args[0] !== '@fixture/one' : args.length !== 0)
        throw new Error('Unexpected refresh arguments');
      switch (++call) {
        case 1: return Promise.resolve(false);
        case 2: return Promise.reject(new Error('PRIVATE_FIXTURE'));
        case 3: throw new Error('PRIVATE_FIXTURE');
        default: return Promise.resolve(true);
      }
    };
  }
`;

test('desktop refresh errors are private and the pipe remains usable after failure', async () => {
  const home = mkdtempSync(join(tmpdir(), 'npm-safe-desktop-refresh-'));
  const entry = fileURLToPath(new URL('../resources/extensions/core/engine.mjs', import.meta.url));
  const child = spawn(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(preload), entry, '--pipe'], {
    cwd: home, windowsHide: true, timeout: 15_000,
    env: {
      HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
      TEMP: home, TMP: home, TMPDIR: home, SystemRoot: process.env.SystemRoot,
    },
  });
  const closed = once(child, 'close');
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let diagnostics = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { diagnostics += chunk; });
  let id = 0;
  try {
    for (const [method, data, error] of [
      ['refreshPackage', { name: '@fixture/one' }, '包刷新失败，请稍后重试。'],
      ['refreshAll', {}, '未能完成全部刷新，部分包可能仍显示旧数据，请稍后重试。'],
    ] as const) {
      for (const failed of [true, true, true, false]) {
        child.stdin.write(JSON.stringify({ id: ++id, method, params: [data] }) + '\n');
        const reply = await replies.next();
        assert.equal(reply.done, false, diagnostics);
        assert.deepEqual(JSON.parse(reply.value), failed ? { id, error } : { id, result: { value: null } });
      }
    }
  } finally {
    child.stdin.end();
    const [code] = await closed;
    rmSync(home, { recursive: true, force: true });
    assert.equal(code, 0, diagnostics);
    assert.doesNotMatch(diagnostics, /PRIVATE_FIXTURE/);
  }
});

test('a first write before opening history preserves the legacy file, pin and mode over the pipe', async () => {
  const home = mkdtempSync(join(tmpdir(), 'npm-safe-desktop-origin-'));
  const entry = fileURLToPath(new URL('../resources/extensions/core/engine.mjs', import.meta.url));
  const dir = join(home, '.npm-safe');
  mkdirSync(dir);
  writeFileSync(join(dir, 'history.json'), JSON.stringify([
    { packageName: 'legacy', score: 95, level: 'safe', timestamp: '2020-01-01' },
  ]));
  const child = spawn(process.execPath, [entry, '--pipe'], {
    cwd: home, windowsHide: true, timeout: 15_000,
    env: { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
      TEMP: home, TMP: home, TMPDIR: home, SystemRoot: process.env.SystemRoot },
  });
  const closed = once(child, 'close');
  const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const origin = { sourceKind: 'github', targetKind: 'npm', pinnedSpec: 'github:sample/orbit#' + 'a'.repeat(40) };
  const item = { packageName: 'orbit', score: 94, level: 'safe', timestamp: '2026-12-26', origin };
  try {
    child.stdin.write(JSON.stringify({ id: 1, method: 'addHistory', params: [item] }) + '\n');
    assert.deepEqual(JSON.parse((await replies.next()).value), { id: 1, result: { value: null } });
    child.stdin.write(JSON.stringify({ id: 2, method: 'getHistory', params: [{}] }) + '\n');
    const rows = JSON.parse((await replies.next()).value).result.value;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], item);
    assert.equal(rows[1].packageName, 'legacy');
    assert.equal(rows[1].origin, undefined);
  } finally {
    child.stdin.end();
    const [code] = await closed;
    rmSync(home, { recursive: true, force: true });
    assert.equal(code, 0);
  }
});
