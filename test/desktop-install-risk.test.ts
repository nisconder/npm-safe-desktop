import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../resources/js/main.js', import.meta.url), 'utf8')
  .split('void startApp().catch(')[0];

function assessment(packageKind = 'npm') {
  const isPlugin = packageKind === 'dsh-plugin';
  return {
    packageKind,
    packageName: isPlugin ? '@example/dsh-plugin' : 'lodash',
    version: '1.2.3',
    sourceKind: 'npm',
    sourceLabel: 'npm registry',
    sourceUrl: 'https://www.npmjs.com/package/lodash',
    riskLevel: 'low',
    safetyScore: 100,
    summary: '检查完成',
    checks: [],
    findings: [],
    safeInstallCommand: isPlugin ? 'dsh plugin --profile web add @example/dsh-plugin@1.2.3' : 'npm install lodash@1.2.3',
    inspectedAt: '2026-11-13T12:00:00Z',
    integrityVerified: true,
  };
}

function form(targetKind = 'auto', result = assessment(), failure?: Error, historyError?: Error) {
  const calls: { method: string; data: any }[] = [];
  const elements: Record<string, any> = {
    'check-name': { value: result.packageName, disabled: false },
    'check-target-kind': { value: targetKind, disabled: false },
    'check-btn': { textContent: '生成风险卡', dataset: {}, disabled: false },
    'check-result': { innerHTML: '', querySelector: () => null },
    'status-bar': { textContent: '', className: '' },
  };
  const context = vm.createContext({
    document: {
      getElementById: (id: string) => elements[id],
      createElement: () => ({
        textContent: '',
        get innerHTML() {
          return this.textContent.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        },
      }),
    },
    testResult: result,
    testCallEngine: async (method: string, data: unknown) => {
      calls.push({ method, data: JSON.parse(JSON.stringify(data)) });
      if (method === 'assessInstallRisk') {
        assert.equal(elements['check-target-kind'].disabled, true);
        assert.equal(elements['check-name'].disabled, true);
        if (failure) throw failure;
        return result;
      }
      assert.equal(method, 'addHistory');
      if (historyError) throw historyError;
    },
  });
  vm.runInContext(source, context);
  vm.runInContext('callEngine = testCallEngine', context);
  return {
    elements,
    calls,
    render: () => vm.runInContext('renderInstallRisk(testResult)', context),
    scan: () => vm.runInContext('handleCheck()', context) as Promise<void>,
  };
}

describe('desktop package-type preflight', () => {
  it('labels ordinary npm packages without a DSH installation contract', () => {
    const page = form();
    page.render();
    const html = page.elements['check-result'].innerHTML;
    assert.match(html, /npm 安装检查/);
    assert.match(html, /npm install lodash@1\.2\.3/);
    assert.doesNotMatch(html, /DSH 安装契约|DSH 插件/);
  });

  it('keeps the DSH contract and command for a plugin', () => {
    const page = form('auto', assessment('dsh-plugin'));
    page.render();
    const html = page.elements['check-result'].innerHTML;
    assert.match(html, /DSH 插件/);
    assert.match(html, /DSH 安装契约/);
    assert.match(html, /dsh plugin --profile web add/);
  });

  it('sends the chosen classification mode to the engine and records its result', async () => {
    for (const targetKind of ['auto', 'npm', 'dsh-plugin']) {
      const result = assessment(targetKind === 'dsh-plugin' ? 'dsh-plugin' : 'npm');
      const page = form(targetKind, result);
      await page.scan();
      assert.deepEqual(page.calls[0], {
        method: 'assessInstallRisk',
        data: { input: result.packageName, profile: 'web', targetKind },
      });
      assert.equal(page.calls[1].method, 'addHistory');
      assert.equal(page.calls[1].data.level, 'safe');
      assert.equal(page.calls[1].data.version, '1.2.3');
      assert.equal(page.elements['check-target-kind'].disabled, false);
      assert.equal(page.elements['check-name'].disabled, false);
      assert.equal(page.elements['check-btn'].disabled, false);
    }
  });

  it('does not turn a GitHub manifest version into a pinned npm release', async () => {
    const page = form('auto', { ...assessment(), sourceKind: 'github' });
    await page.scan();
    assert.equal(page.calls[1].data.version, undefined);
  });

  it('rechecks the exact version in recent records and keeps old unversioned rows readable', async () => {
    const elements = new Map<string, any>();
    const context = vm.createContext({
      document: { getElementById(id: string) {
        if (!elements.has(id)) elements.set(id, { style: {} });
        return elements.get(id);
      } },
      saved: ['1.2.3-rc.1+build', undefined, 'latest'].map((version, i) => ({
        packageName: '@team/pkg' + i, version, level: 'safe', score: 100, timestamp: '2026-12-25T01:00:00Z',
      })),
    });
    vm.runInContext(source, context);
    await vm.runInContext('callEngine = async () => saved; renderOverview()', context);
    const html = elements.get('recent-checks').innerHTML;
    assert.match(html, /data-name="@team\/pkg0@1\.2\.3-rc\.1\+build"/);
    assert.match(html, /data-name="@team\/pkg1"/);
    assert.match(html, /data-name="@team\/pkg2"/);
    assert.doesNotMatch(html, /undefined|@latest/);
  });

  it('preserves the scan when history cannot be written and hides private error details', async () => {
    const page = form('auto', assessment(), undefined, new Error('private/path'));
    await page.scan();
    assert.equal(page.calls.length, 2);
    assert.match(page.elements['check-result'].innerHTML, /npm install lodash@1\.2\.3/);
    assert.match(page.elements['status-bar'].textContent, /历史写入失败/);
    assert.doesNotMatch(page.elements['status-bar'].textContent, /private/);
    assert.equal(page.elements['check-btn'].disabled, false);
  });

  it('escapes engine data in both attributes and text', () => {
    const input = 'x"\'><img src="bad">&';
    const page = form('auto', { ...assessment(), safeInstallCommand: input, sourceUrl: input, summary: input });
    page.render();
    const html = page.elements['check-result'].innerHTML;
    assert.doesNotMatch(html, /<img/);
    assert.equal(html.split('x&quot;&#39;&gt;&lt;img src=&quot;bad&quot;&gt;&amp;').length - 1, 4);
  });

  it('restores the form after a failed scan without recording a result', async () => {
    const page = form('auto', assessment(), new Error('网络请求失败'));
    await page.scan();
    assert.equal(page.calls.length, 1);
    assert.match(page.elements['check-result'].innerHTML, /网络请求失败/);
    assert.equal(page.elements['check-target-kind'].disabled, false);
    assert.equal(page.elements['check-name'].disabled, false);
    assert.equal(page.elements['check-btn'].disabled, false);
  });
});
