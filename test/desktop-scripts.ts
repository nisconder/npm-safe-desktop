import { readFileSync } from 'node:fs';

// Run the same local scripts in their embedded order, excluding the automatic
// startup call so tests can provide transport and DOM adapters first.
const markup = readFileSync(new URL('../resources/index.html', import.meta.url), 'utf8');
export const source = [...markup.matchAll(/<script src="(js\/[\w-]+\.js)"><\/script>/g)]
  .map(([, file]) => readFileSync(new URL('../resources/' + file, import.meta.url), 'utf8'))
  .join('\n').split('void startApp().catch(')[0];
