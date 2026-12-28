import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { source } from './desktop-scripts.js';

const rows = ['safe', 'unknown', 'dangerous'].map((level, index) => ({
  packageName: 'sample-' + index, version: '1.0.0', level, score: 100 - index * 30,
  timestamp: '2026-12-26T01:00:00Z',
}));

function history() {
  const reads: { resolve: (value: unknown) => void; reject: (reason: Error) => void }[] = [];
  const elements = new Map<string, any>();
  function el(id: string) {
    if (!elements.has(id)) elements.set(id, { querySelectorAll: () => [] });
    return elements.get(id);
  }
  const buttons = ['all', 'dangerous', 'unknown', 'suspicious', 'safe'].map(level => ({
    dataset: { level }, pressed: false,
    setAttribute(name: string, value: string) {
      assert.equal(name, 'aria-pressed');
      this.pressed = value === 'true';
    },
  }));
  el('risk-bars').querySelectorAll = () => buttons;
  const ctx = vm.createContext({
    document: { getElementById: el },
    read(method: string) {
      assert.equal(method, 'getHistory');
      return new Promise((resolve, reject) => reads.push({ resolve, reject }));
    },
  });
  vm.runInContext(source, ctx);
  vm.runInContext('callEngine = read; records.init()', ctx);
  return {
    el, buttons, reads,
    refresh: () => vm.runInContext('renderOverview()', ctx) as Promise<void>,
    input(value: string) {
      el('history-query').value = value;
      el('history-query').oninput();
    },
    select(i: number) {
      el('risk-bars').onclick({ target: { closest: () => buttons[i] } });
    },
  };
}

test('unavailable counts never look like zero, even after changing filters or receiving malformed history', async () => {
  const { el, reads, refresh, input, select, buttons } = history();
  const initial = refresh();
  assert.equal(el('history-refresh').ariaDisabled, 'true');
  el('history-refresh').onclick();
  assert.equal(reads.length, 1);
  input('sample');
  assert.match(el('history-count').textContent, /正在读取/);
  reads[0].reject(new Error('private path'));
  await initial;
  select(1);
  input('SAMPLE-2');
  assert.equal(buttons[1].pressed, true);
  assert.equal(el('history-refresh').ariaDisabled, 'false');
  for (const id of ['total-count', 'weekly-count', 'risk-safe', 'risk-unknown', 'risk-suspicious', 'risk-dangerous']) {
    assert.equal(el(id).textContent, '—');
  }
  assert.equal(el('history-count').textContent, '记录读取失败');
  assert.doesNotMatch(el('history-note').textContent, /private/);
  assert.equal(el('history-results').hidden, true);
  const malformed = refresh();
  reads[1].resolve(null);
  await malformed;
  assert.equal(el('history-count').textContent, '记录读取失败');
  const retry = el('history-refresh').onclick();
  reads[2].resolve(rows);
  await retry;
  assert.equal(el('history-count').textContent, '危险 · 匹配 1 条，共 3 条');
  assert.equal(el('history-query').value, 'SAMPLE-2');
  assert.equal(el('history-results').hidden, false);
  assert.equal(el('history-note').textContent, '');
  assert.match(el('recent-checks').innerHTML, /sample-2@1\.0\.0/);
  assert.doesNotMatch(el('recent-checks').innerHTML, /sample-0|sample-1/);
  input('missing');
  assert.equal(el('history-count').textContent, '危险 · 匹配 0 条，共 3 条');
  assert.match(el('recent-checks').innerHTML, /没有匹配/);
  assert.equal(el('risk-dangerous').textContent, 1);
});

test('only a successful empty history shows zero, and only the latest read can settle the view', async () => {
  const { el, reads, refresh } = history();
  const a = refresh(), b = refresh();
  reads[1].resolve([]);
  await b;
  reads[0].reject(new Error('late failure'));
  await a;
  assert.equal(el('history-count').textContent, '全部历史 · 0 条');
  assert.equal(el('risk-dangerous').textContent, 0);
  assert.match(el('recent-checks').innerHTML, /还没有记录/);
  const c = refresh(), d = refresh();
  reads[3].reject(new Error('cannot read'));
  await d;
  reads[2].resolve(rows);
  await c;
  assert.equal(el('history-count').textContent, '记录读取失败');
  assert.equal(el('risk-dangerous').textContent, '—');
});

test('failure after a successful read clears stale rows, pagination and expanded statistics', async () => {
  const { el, reads, refresh } = history();
  const first = refresh();
  reads[0].resolve(Array(5).fill(rows).flat());
  await first;
  assert.match(el('history-pager').innerHTML, /下一页/);
  assert.match(el('gauge-summary').textContent, /平均分/);
  assert.match(el('weekly-chart').innerHTML, /mini-bar/);
  const next = refresh();
  reads[1].reject(new Error('offline'));
  await next;
  assert.equal(el('history-stats').hidden, true);
  assert.equal(el('gauge-summary').textContent, '');
  for (const id of ['weekly-chart', 'history-pager', 'recent-checks']) assert.equal(el(id).innerHTML, '');
});
