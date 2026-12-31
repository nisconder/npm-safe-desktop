import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAssets } from '../scripts/lint-assets.mjs';

const manifest = [
  '//go:embed resources/index.html resources/styles.css',
  '//go:embed resources/js/app.js resources/icons/app.svg',
  'var assets embed.FS',
  '//go:embed resources/icons/native.png',
  'var appIcon []byte',
].join('\r\n');
const html = '<link href="/styles.css?v=1" rel="stylesheet"><script defer src="./js/app.js"></script>' +
  '<img src="icons/app.svg#logo"><!-- <img src="old.png"> --><img src="data:image/png,AA">';

test('accept repeated embed directives, URL suffixes and a separate native icon', () => {
  assert.equal(checkAssets(manifest, html, path => !path.endsWith('native.png')), 4);
});

test('require each local webview reference in the assets FS', () => {
  for (const tag of ['<script src="extra.js"></script>', '<link rel=stylesheet href=extra.css>',
    '<link rel="icon" href="icons/native.png">', "<img data-src='icons/app.svg' src='extra.svg'>"]) {
    assert.throws(() => checkAssets(manifest, html + tag, () => true), /add resources\/.* to main\.go/);
  }
});

test('reject a missing embedded file, missing FS or empty scan', () => {
  assert.throws(() => checkAssets(manifest, html, path => !path.endsWith('app.js')), /missing on disk: resources\/js\/app\.js/);
  assert.throws(() => checkAssets(manifest.replace('var assets', 'var other'), html, () => true), /missing .*embed/);
  assert.throws(() => checkAssets(manifest, '<!-- <script src="old.js"> -->', () => true), /no local asset/);
});
