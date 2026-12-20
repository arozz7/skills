// Manual check of ANY output folder in headless Chrome/Edge:  node tests/viewer-smoke.mjs <out-dir>
// Renders every view plus a scoped variant per node kind and prints the card counts. Exit 1 on any script error.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findBrowser } from '../scripts/lib/uitest.mjs';

const out = process.argv[2];
if (!out) { console.log('usage: node tests/viewer-smoke.mjs <out-dir>   (the folder that contains .codeblue/)'); process.exit(2); }
const browser = findBrowser();
if (!browser) { console.log('NOT RUN: no Chrome/Edge found.'); process.exit(2); }
const html = path.resolve(out, '.codeblue', 'index.html').replace(/\\/g, '/');
const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=15000', '--dump-dom', 'file:///' + html + '?selftest=1'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const body = dom.match(/<body[^>]*>/)[0];
const res = JSON.parse((body.match(/data-selftest="([^"]*)"/) || [0, '{}'])[1].replace(/&quot;/g, '"'));
for (const [k, v] of Object.entries(res)) console.log(String(v).startsWith('ERROR') ? '✗' : '✓', k.padEnd(28), v);
const bad = /data-errors/.test(body) || Object.values(res).some(v => String(v).startsWith('ERROR')) || !/data-ready="1"/.test(body);
console.log(bad ? 'FAILED' : 'ALL VIEWS OK');
process.exit(bad ? 1 : 0);
