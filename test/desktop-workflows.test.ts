import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseRegistrySpec } from '@npm-safe/core';
import { desktopWorkflows, comparisonView } from '../resources/extensions/core/workflows.mjs';

const operationId = 'fixture-001';
const target = { name: 'polar', from: '1.0.0', to: '1.1.0', operationId };
const item = { ruleId: 'fixture', severity: 'medium', message: 'observed', filePath: 'a.js', lineNumber: 3 };
function sample(version: string) {
  return { version, report: { version, packageName: 'polar', scannerFingerprint: 'same', findings: [item],
    contentScan: { status: 'complete', integrityVerified: true } } };
}
const diff = () => ({
  packageName: 'polar', status: 'complete', before: sample(target.from), after: sample(target.to),
  findings: { added: [item], removed: [item], persisting: [{ before: item, after: item }],
    unverifiedBefore: [], unverifiedAfter: [] },
  manifestChanges: [{ kind: 'added', path: '/scripts', after: { install: 'node setup.js' } }],
  startupActivities: { status: 'comparable', reasons: [], beforeOnly: [], afterOnly: [], shared: [] },
});

test('watch revalidates membership, treats false as failure and cancels only the requested job', async () => {
  const calls: string[] = [];
  let ready!: () => void;
  const started = new Promise<void>(resolve => { ready = resolve; });
  const { methods: m } = desktopWorkflows({
    getWatchlist: async () => ['polar', 'ember', 'wait'],
    refreshPackage: async (name: string, { signal }: { signal: AbortSignal }) => {
      calls.push(name);
      if (name === 'wait') {
        ready();
        return new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('PRIVATE'))));
      }
      return name === 'polar';
    },
  }, parseRegistrySpec);
  const refresh = (name: string) => m.refreshWatched({ name, operationId });
  assert.equal(await refresh('removed'), 'removed');
  assert.equal(await refresh('polar'), 'updated');
  await assert.rejects(refresh('ember'), /刷新失败/);
  const pending = refresh('wait');
  await started;
  assert.equal(m.cancelOperation({ operationId: 'other-id' }), false);
  await assert.rejects(refresh('polar'), /仍在处理/);
  assert.equal(m.cancelOperation({ operationId }), true);
  await assert.rejects(pending, /已取消/);
  assert.equal(m.cancelOperation({ operationId }), false);
  assert.deepEqual(calls, ['polar', 'ember', 'wait']);
});

test('comparison keeps manifest evidence but never calls unmatched signals removed under uncertainty', () => {
  for (const cause of ['rules', 'coverage', 'integrity', 'status']) {
    const value = diff();
    if (cause === 'rules') value.after.report.scannerFingerprint = 'other';
    if (cause === 'coverage') value.after.report.contentScan.status = 'partial';
    if (cause === 'integrity') value.before.report.contentScan.integrityVerified = false;
    if (cause === 'status') value.status = 'inconclusive';
    const view = comparisonView(value, target.name, target.from, target.to);
    assert.equal(view.comparable, false);
    assert.equal(view.added.count + view.removed.count, 0);
    assert.equal(view.unverifiedBefore.count, 1);
    assert.equal(view.unverifiedAfter.count, 1);
    assert.equal(view.persisting.count, 1);
    assert.equal(view.changes.items[0].path, '/scripts');
    assert.equal(view.startup.status, 'limited');
  }
  const bad = diff();
  bad.after.report.packageName = 'unrelated';
  assert.throws(() => comparisonView(bad, target.name, target.from, target.to), /不一致/);
});

test('read-only comparison rejects other sources and identical pins, pages exact reports and releases them', async () => {
  const d = diff();
  d.before.report.findings[0] = { ...item, message: '🌊'.repeat(24000) };
  d.findings.added = [...Array(63).fill(item), { ...item, severity: 'critical' }];
  let calls = 0;
  const { methods: m } = desktopWorkflows({
    comparePackageVersions: async () => { calls++; return d; },
    resolveReleaseVersion: async () => { throw Error('PRIVATE'); },
  }, parseRegistrySpec);
  await assert.rejects(m.compareReleases({ ...target, name: 'github:o/r' }), /无法完成/);
  await assert.rejects(m.compareReleases({ ...target, name: 'other@1.2.3' }), /无法完成/);
  await assert.rejects(m.compareReleases({ ...target, to: target.from }), /无法完成/);
  await assert.rejects(m.resolveComparison({ ...target, selector: 'bad' }), /无法解析/);
  assert.equal(calls, 0);
  const view = await m.compareReleases(target);
  assert.equal(view.comparable, true);
  assert.equal(view.added.count, 64);
  assert.equal(view.added.items.length, 60);
  assert.equal(view.added.items[0].severity, 'critical');
  const read = (page: number) => m.comparisonReport({ operationId, part: 'before', page });
  assert.equal(read(0).total, 2);
  assert.deepEqual(JSON.parse(read(0).text + read(1).text), d.before);
  assert.throws(() => read(-1));
  assert.throws(() => m.comparisonReport({ operationId, part: '__proto__', page: 0 }));
  assert.throws(() => m.comparisonReport({ operationId: 'other-id', part: 'before', page: 0 }));
  m.forgetComparison({ operationId });
  assert.throws(() => read(0));
});
