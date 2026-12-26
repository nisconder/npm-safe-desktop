import assert from 'node:assert/strict';
import vm from 'node:vm';
import { test } from 'node:test';
import { source } from './desktop-scripts.js';

const context = vm.createContext({});
vm.runInContext(source, context);
const workflow = vm.runInContext('workflow', context);
const trial = vm.runInContext('ciTrial', context);
const now = '2025-12-01T00:00:00.000Z';
const version = '1.0.0', name = '@scope/orbit', pinnedSpec = name + '@' + version;
const coverage = { status: 'complete', filesScanned: 3, filesSkipped: 0, truncated: false, integrityMismatch: false,
  startupReviews: 0, deferredRuntimePaths: 0, severeFindings: 0, omittedFindings: 0 };
const card = {
  packageName: name, version, pinnedSpec, packageKind: 'npm', sourceKind: 'npm', registryScope: 'npm-public',
  riskLevel: 'low', safetyScore: 100, integrityVerified: true, coverage, inspectedAt: now,
  checks: ['source-pin', 'lifecycle', 'dependency-specs'].map(id => ({ id, status: 'pass' })),
  findings: [], safeInstallCommand: 'npm install ' + pinnedSpec,
};

test('replay preserves mode and never interprets GitHub evidence as a package release', () => {
  const pin = 'github:sample/orbit#' + 'b'.repeat(40);
  const npm = { packageName: name, version };
  const origin = { targetKind: 'dsh-plugin', sourceKind: 'github', pinnedSpec: pin };
  assert.deepEqual({ ...workflow.target(npm) }, { source: 'npm', kind: 'auto', input: pinnedSpec });
  assert.deepEqual({ ...workflow.target({ packageName: name, origin }) }, { source: 'github', kind: 'dsh-plugin', input: pin });
  for (const row of [
    { packageName: name }, { ...npm, origin }, { ...npm, version: 'latest' }, { ...npm, version: '1.0.0-01' },
    { ...npm, packageName: 'other@latest' }, { ...npm, origin: { ...origin, sourceKind: 'npm' } },
    { origin: { ...origin, pinnedSpec: 'github:sample/orbit#main' } },
    { origin: { ...origin, pinnedSpec: pin.replace('orbit', 'orbit.git') } },
    { origin: { ...origin, targetKind: 'invalid' } }, { origin: { ...origin, targetKind: ['npm'] } },
  ]) assert.equal(workflow.target(row), null, JSON.stringify(row));
});

test('only an exact command and complete, consistent evidence can offer copying', () => {
  assert.equal(workflow.decision(card), 'preview');
  assert.equal(workflow.decision({ riskLevel: 'high' }), 'stop');
  assert.equal(workflow.decision({ integrityVerified: false }), 'stop');
  for (const riskLevel of ['low', 'medium', 'high', 'unknown']) {
    for (const status of ['complete', 'partial', 'unavailable', 'failed', undefined]) {
      for (const integrityVerified of [true, false, null, undefined]) {
        const next = { ...card, riskLevel, integrityVerified, coverage: { ...coverage, status } };
        assert.equal(workflow.decision(next) === 'preview',
          riskLevel === 'low' && status === 'complete' && integrityVerified === true);
      }
    }
  }
  for (const delta of [
    { sourceKind: 'github' }, { pinnedSpec: 'wrong@1.0.0' }, { version: 'next' }, { checks: [] },
    { safeInstallCommand: card.safeInstallCommand + ' && extra' }, { coverage: undefined },
    { safetyScore: NaN }, { inspectedAt: undefined }, { packageKind: 'unknown' },
    { checks: [...card.checks, { id: 'unknown', status: 'unknown' }] },
    ...[{ truncated: true }, { filesScanned: 0 }, { startupReviews: 1 }, { deferredRuntimePaths: 1 },
      { severeFindings: 1 }, { integrityMismatch: true }, { omittedFindings: 1 }, { filesSkipped: -1 }]
      .map(item => ({ coverage: { ...coverage, ...item } })),
  ]) assert.notEqual(workflow.decision({ ...card, ...delta }), 'preview', JSON.stringify(delta));
});

test('late or failed reviews cannot unlock the command, and a benign review cannot lower a static warning', () => {
  const report = { status: 'complete', verdict: 'benign', coverage: { sourceCoverage: 'complete' }, findings: [] };
  assert.equal(workflow.decision(card, { report }), 'preview');
  assert.equal(workflow.decision(card, {}, true), 'pending');
  for (const review of [{ error: 'network' }, { superseded: true }, { malicious: true, report },
    { unresolved: true, report }, { report: { ...report, sourceRequestFailure: 'limit' } },
    { report: { ...report, status: 'failed' } }, { report: { ...report, coverage: { sourceCoverage: 'partial' } } },
    { report: { ...report, verdict: 'unknown' } }, { report: { ...report, verdict: 'malicious' } }]) {
    assert.notEqual(workflow.decision(card, review), 'preview');
  }
  assert.equal(workflow.decision({ ...card, riskLevel: 'high' }, { report }), 'stop');
});

const row = { name, version, exists: true, level: 'safe', score: 96, deepScanStatus: 'complete', findingCount: 0, blockingReasons: [] };
const report = {
  scannedAt: now, registryScope: 'npm-public', dependencyCount: 3, deep: true, failLevel: 'dangerous', failed: true,
  summary: { safe: 2, suspicious: 0, dangerous: 0, unknown: 1, errors: 0, deepIncomplete: 1 },
  packages: [
    { ...row, privateData: 'PRIVATE' },
    { ...row, version: '1.1.0', findingCount: 1, ruleIds: ['install-script'] },
    { ...row, version: '1.2.0', level: 'unknown', deepScanStatus: 'partial', blockingReasons: ['incomplete', 'threshold'] },
  ],
};

test('CI trial preserves same-name versions and the original decision without retaining private fields', () => {
  const result = trial.project({ ...report, dir: 'PRIVATE' });
  assert.deepEqual({ ...trial.summary(result.packages) }, { block: 1, review: 1, rest: 1 });
  assert.deepEqual(Array.from(result.packages, (p: any) => p.version), ['1.0.0', '1.1.0', '1.2.0']);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
  assert.equal(result.failed, true);
  assert.equal(trial.project({ ...report, registryScope: undefined }).registryScope, undefined);
});

test('CI trial rejects inconsistent row decisions and summaries, bad types, unrelated reports and oversized batches', () => {
  const replace = (patch: object) => ({ ...report, packages: [{ ...report.packages[0], ...patch }, ...report.packages.slice(1)] });
  for (const invalid of [
    null, {}, { ...report, packages: undefined }, { ...report, dependencyCount: 2 }, { ...report, failed: false },
    { ...report, registryScope: 'https://example.invalid' }, { ...report, failLevel: 'constructor' },
    { ...report, summary: { ...report.summary, errors: 1 } }, { ...report, scannedAt: '2025' },
    replace({ version: 'latest' }), replace({ level: '__proto__' }), replace({ findingCount: -1 }),
    replace({ blockingReasons: ['advisory'] }), replace({ blockingReasons: ['threshold'] }),
    replace({ blockingReasons: ['unknown'] }), replace({ deepScanStatus: 'partial' }), replace({ exists: false }),
    replace({ sourceReview: { status: 'complete' } }), replace({ malwareAdvisories: [] }),
    replace({ startupAnalysis: { reviews: 'invalid' } }), replace({ ruleIds: ['<svg>'] }),
    { ...report, dependencyCount: 10001, packages: Array(10001).fill(row) },
  ]) assert.throws(() => trial.project(invalid));
});

test('CI side-by-side is opt-in and requires a unique exact public npm match with time and policy', () => {
  const pair = { checked: false };
  const scope = vm.createContext({ document: { getElementById: () => pair }, input: report, card });
  // Exercise the private state with the actual UI loader below, including a superseded selection.
  const elements = new Map<string, any>([['ci-pair', pair]]);
  scope.document.getElementById = (id: string) => {
    if (!elements.has(id)) elements.set(id, { files: [], querySelectorAll: () => [] });
    return elements.get(id);
  };
  Object.assign(scope, { TextDecoder, Uint8Array });
  vm.runInContext(source + '\nciTrial.init();', scope);
  const match = (next = card) => {
    scope.card = next;
    return vm.runInContext('ciTrial.match(card)', scope);
  };
  const load = (input: any) => {
    const bytes = Buffer.from(JSON.stringify(input));
    const file = { size: bytes.length, arrayBuffer: async () => bytes };
    return elements.get('ci-file').onchange({ target: { files: [file] } });
  };
  return (async () => {
    await load(report);
    assert.equal(match(), null);
    pair.checked = true;
    assert.equal(match().blocked, false);
    assert.match(match().policy, /dangerous/);
    assert.equal(match({ ...card, version: '1.2.0', pinnedSpec: name + '@1.2.0' }).blocked, true);
    assert.equal(match({ ...card, sourceKind: 'github' }), null);
    for (const patch of [{ registryScope: undefined }, { registryScope: 'custom' },
      { scannedAt: '2999-01-01T00:00:00.000Z' }, { packages: [row, row, report.packages[2]] }]) {
      await load({ ...report, ...patch });
      pair.checked = true;
      assert.equal(match(), null);
    }
    await load({ ...report, packages: [{ ...row, sourceReview: { status: 'complete', verdict: 'malicious' } },
      report.packages[1], report.packages[2]] });
    pair.checked = true;
    assert.equal(match().blocked, false);
    assert.equal(match().alert, true);
    const stale = load(report);
    elements.get('ci-clear').onclick();
    await stale;
    pair.checked = true;
    assert.equal(match(), null);
  })();
});
