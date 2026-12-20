// Regression tests: scanning code that uses names inherited by every JS object, and --open on every OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { cb, tmpdir, write, readBp } from './helpers.mjs';
import { openCommand, openFile } from '../scripts/lib/open.mjs';

test('scan survives code that calls or defines constructor / toString / valueOf', () => {
  const t = tmpdir(); const repo = path.join(t, 'repo');
  write(repo, 'src/a.js', [
    'class Box { constructor(v) { this.v = v; } toString() { return String(this.v); } valueOf() { return this.v; } }',
    'function make(v) { const b = new Box(v); b.constructor(v); b.hasOwnProperty("v"); return b.toString() + b.valueOf(); }',
    'module.exports = { make, Box };', ''].join('\n'));
  write(repo, 'src/b.js', 'const { make } = require("./a");\nfunction run() { return make(1).toString(); }\nmodule.exports = { run };\n');
  const out = cb(t, 'scan', repo, '--out', path.join(t, 'o'));
  assert.doesNotMatch(out, /CB error/);
  assert.ok(readBp(path.join(t, 'o')).nodes.some(n => n.kind === 'sym' && n.label === 'make'));
});

test('scan can scan the skill itself', () => {
  const t = tmpdir();
  const out = cb(t, 'scan', path.join(import.meta.dirname, '..'), '--out', path.join(t, 'o'));
  assert.doesNotMatch(out, /CB error/);
});

test('openCommand picks the right launcher per OS and never uses a shell string', () => {
  const f = '/tmp/my report/index.html';
  assert.deepEqual(openCommand('darwin', f), { cmd: 'open', args: [f] });
  assert.deepEqual(openCommand('linux', f), { cmd: 'xdg-open', args: [f] });
  assert.deepEqual(openCommand('freebsd', f), { cmd: 'xdg-open', args: [f] });
  assert.deepEqual(openCommand('win32', f), { cmd: 'rundll32', args: ['url.dll,FileProtocolHandler', f] });
});

test('openFile reports false instead of throwing when the launcher is missing', async () => {
  const missing = () => { const e = new EventEmitter(); setImmediate(() => e.emit('error', new Error('ENOENT'))); return e; };
  assert.equal(await openFile('x.html', { platform: 'linux', spawnFn: missing }), false);
});
