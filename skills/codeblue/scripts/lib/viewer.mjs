// Viewer builder: joins viewer/ parts (shell + css + js) into ONE self-contained index.html with the blueprint inlined.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { viewerPath } from './graph.mjs';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'viewer');
const JS_PARTS = ['core', 'layout', 'views', 'views2', 'render', 'table', 'ui', 'story', 'storybuilder'];
const part = f => fs.readFileSync(path.join(DIR, f), 'utf8');

// Exposed so tests can load the DOM-free parts in a VM.
export function viewerScript() { return JS_PARTS.map(p => part(p + '.js')).join('\n'); }

export function buildViewer(out, bp, { theme = 'dark', file = null } = {}) {
  // Escape < > so scanned code containing </script> can't break out of the inline script.
  const json = JSON.stringify(bp).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/\u2028|\u2029/g, '');
  const js = viewerScript().replace('__DATA__', () => json).replace('__THEME__', theme === 'light' ? 'light' : '');
  const html = part('shell.html').replace('/*__CSS__*/', () => part('style.css')).replace('/*__JS__*/', () => js.replace(/<\/script/gi, '<\\/script'));
  const p = file || viewerPath(out);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, html);
  return p;
}
