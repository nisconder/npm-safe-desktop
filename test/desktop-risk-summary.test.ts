import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { source } from './desktop-scripts.js';

const clean = {
  packageKind: 'npm', packageName: 'orbit', version: '1.1.0', pinnedSpec: 'orbit@1.1.0',
  sourceKind: 'npm', sourceLabel: 'npm registry', inspectedAt: '2026-12-26T11:00:00Z',
  riskLevel: 'low', safetyScore: 100, safeInstallCommand: 'npm install orbit@1.1.0',
  integrityVerified: true, findings: [], summary: '已检查',
  checks: ['source-pin', 'lifecycle', 'dependency-specs'].map(id => ({ id, label: id, detail: 'ok', status: 'pass' })),
  coverage: { status: 'complete', filesScanned: 3, filesSkipped: 0, truncated: false, integrityMismatch: false,
    startupReviews: 0, deferredRuntimePaths: 0, severeFindings: 0, omittedFindings: 0 },
};
const lifecycle = {
  id: 'lifecycle-script', severity: 'warning', title: '安装时会自动运行脚本',
  detail: 'postinstall: node setup.js', recommendation: '审查脚本及其调用文件。',
};
const scripted = { ...clean, riskLevel: 'medium', safetyScore: 90, findings: [lifecycle] };

function render(result: object) {
  const decision = { innerHTML: '' };
  const root = { innerHTML: '', querySelector: (s: string) => s === '[data-decision]' ? decision : null };
  const ctx = vm.createContext({ document: { getElementById: () => root }, result });
  vm.runInContext(source, ctx);
  vm.runInContext('renderInstallRisk(result)', ctx);
  return {
    html: root.innerHTML,
    refresh(card: object, ci?: object) {
      Object.assign(ctx, { card, ci });
      vm.runInContext('ciTrial.match = () => ci; Object.assign(activeRiskCard, card); refreshDecision(activeRiskCard)', ctx);
      return decision.innerHTML;
    },
  };
}

test('keeps the package, version, Chinese verdict and hook ahead of the score without repeating advice', () => {
  const { html } = render(scripted);
  assert.match(html, /orbit[\s\S]*1\.1\.0[\s\S]*需审查[\s\S]*Medium[\s\S]*先看安装脚本[\s\S]*postinstall[\s\S]*静态安全分[\s\S]*90/);
  assert.match(html, /摘要已核验 · 深扫完成[\s\S]*已扫描 3 个文件 · 跳过 0 个文件/);
  assert.match(html, /需要处理[\s\S]*postinstall: node setup\.js/);
  assert.equal(html.split(lifecycle.recommendation).length, 2);
  assert.doesNotMatch(html, /data-copy-command/);
});

test('keeps free-form script text in escaped evidence and leaves unknown hooks out of the headline', () => {
  const { html } = render({ ...scripted, findings: [{ ...lifecycle, detail: '<img>: postinstall: arbitrary' }] });
  assert.doesNotMatch(html.split('静态安全分')[0], /postinstall|img|arbitrary/);
  assert.match(html, /&lt;img&gt;: postinstall: arbitrary/);
  assert.doesNotMatch(html, /<img>/);
});

test('promotes a danger over a script warning, then prioritizes malicious source review', () => {
  const { html, refresh } = render({ ...scripted, findings: [lifecycle,
    { id: 'scan', severity: 'danger', title: '危险 <signal>', detail: '细节', recommendation: '检查文件' }] });
  assert.match(html, /暂停安装[\s\S]*危险 &lt;signal&gt;[\s\S]*静态安全分/);
  assert.doesNotMatch(html, /<signal>|先看安装脚本|data-copy-command/);
  const reviewed = refresh({ malicious: true, review: { error: 'retry failed' } });
  assert.match(reviewed, /暂停安装[\s\S]*源码复核曾发现恶意行为/);
  assert.doesNotMatch(reviewed, /data-copy-command/);
});

test('coverage gaps and superseded reviews stay visible ahead of lifecycle advice', () => {
  const { html } = render({ ...scripted, coverage: { ...clean.coverage, status: 'partial',
    skippedText: [{ path: 'package/large.js', reason: 'byte-limit' }], startupReviews: 2, deferredRuntimePaths: 1 } });
  assert.match(html, /查看覆盖缺口[\s\S]*package\/large\.js[\s\S]*待复核启动行为 2 项 · 延后路径 1 条/);
  assert.doesNotMatch(html, /先看安装脚本|data-copy-command/);
  const { refresh } = render(scripted);
  assert.match(refresh({ review: { superseded: true } }), /先复核证据[\s\S]*上一张卡/);
  assert.match(refresh({ review: { error: 'offline' } }), /先复核证据[\s\S]*请查看源码复核结果/);
});

test('re-evaluates CI restrictions on the visible card without losing the pinned command', () => {
  const { html, refresh } = render(clean);
  assert.match(html, /可预览固定版本命令[\s\S]*data-copy-command/);
  for (const blocked of [true, false]) {
    const paired = refresh({}, { blocked, alert: true, verdict: '报告结论', label: '报告提示', policy: '项目策略' });
    assert.match(paired, blocked ? /先核对项目阻断原因/ : /核对项目报告中的风险信号/);
    assert.match(paired, /报告结论 · 报告提示[\s\S]*项目策略/);
    assert.doesNotMatch(paired, /data-copy-command|npm install/);
  }
  assert.match(refresh({}), /npm install orbit@1\.1\.0[\s\S]*data-copy-command/);
});
