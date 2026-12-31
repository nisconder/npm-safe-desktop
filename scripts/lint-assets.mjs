import { lstatSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Match only the literal file list attached to the webview FS. The native
// window icon is embedded separately and is not served by fs.Sub(assets, ...).
export function checkAssets(go, html, isFile) {
  const block = /^((?:[ \t]*\/\/go:embed[ \t]+[^\n]+\n)+)[ \t]*var[ \t]+assets[ \t]+embed\.FS\b/m
    .exec(go.replaceAll('\r\n', '\n'));
  if (!block) throw new Error('main.go: missing //go:embed list for var assets embed.FS');
  const embedded = new Set(block[1].trim().split('\n').flatMap(line => line.trim().split(/\s+/).slice(1)));
  for (const file of embedded) {
    if (!/^resources\/[\w./-]+$/.test(file) || file.split('/').includes('..')) {
      throw new Error('main.go: expected literal resources/ paths, found ' + file);
    }
    if (!isFile(file)) throw new Error('main.go: embedded file missing on disk: ' + file);
  }

  const refs = new Set(['resources/index.html']);
  const tags = /<!--[\s\S]*?-->|<(script|link|img)\b((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
  for (const [, name, text] of html.matchAll(tags)) {
    if (!name) continue;
    const attrs = {};
    for (const [, key, quoted, single, bare] of text.matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      attrs[key.toLowerCase()] = quoted ?? single ?? bare;
    }
    const link = name.toLowerCase() === 'link';
    if (link && !/\b(stylesheet|icon)\b/i.test(attrs.rel)) continue;
    const ref = (link ? attrs.href : attrs.src)?.trim();
    if (!ref || /^(?:[a-z][\w+.-]*:|\/\/|#)/i.test(ref)) continue;
    refs.add('resources' + decodeURIComponent(new URL(ref, 'https://local.invalid/').pathname));
  }
  if (refs.size === 1) throw new Error('resources/index.html: no local asset references found');
  for (const file of refs) {
    if (!embedded.has(file)) throw new Error('resources/index.html: add ' + file + ' to main.go //go:embed for assets');
  }
  return refs.size;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const count = checkAssets(readFileSync('main.go', 'utf8'), readFileSync('resources/index.html', 'utf8'),
      file => lstatSync(file, { throwIfNoEntry: false })?.isFile());
    console.log('Verified Wails UI assets:', count);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
