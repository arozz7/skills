// Doc-contract test: every command and flag that SKILL.md documents must exist in
// the CLI (HELP text) AND be read by real code. A flag that is accepted but never
// read (e.g. `--pull`) fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, '..');
const skillMd = fs.readFileSync(path.join(ROOT, 'SKILL.md'), 'utf8');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? sourceFiles(path.join(dir, e.name))
      : e.name.endsWith('.mjs') ? [path.join(dir, e.name)] : []);
}
const code = sourceFiles(path.join(ROOT, 'scripts')).map(f => fs.readFileSync(f, 'utf8')).join('\n');
const help = (code.match(/const HELP = `([\s\S]*?)`;/) || [])[1] || '';

// Strip the "planned" section: features explicitly marked unimplemented are exempt.
const documented = skillMd.split(/^## Planned/m)[0];

const commands = [...new Set([...documented.matchAll(/\bCB ([a-z]+)\b/g)].map(m => m[1]))];
const flagsDoc = [...new Set([...documented.matchAll(/(?<![\w-])--([a-z][a-z-]+)/g)].map(m => m[1]))];

test('every documented command has a handler and a HELP entry', () => {
  const missing = commands.filter(c => !new RegExp(`case '${c}'`).test(code) || !help.includes(`CB ${c}`));
  assert.deepEqual(missing, [], `documented but not implemented: ${missing.join(', ')}`);
});

test('every documented flag is in HELP and is read by code', () => {
  const read = f => new RegExp(`(?:arg|flags|argAll)\\([^,)]+,\\s*'${f}'`).test(code);
  const missing = flagsDoc.filter(f => !help.includes(`--${f}`) || !read(f));
  assert.deepEqual(missing, [], `documented but not wired: ${missing.map(f => '--' + f).join(', ')}`);
});

test('SKILL.md front matter is valid and the description stays focused', () => {
  const fm = skillMd.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(fm, 'front matter present');
  assert.match(fm[1], /^name: codeblue$/m);
  const desc = fm[1].match(/^description:\s*(.*)$/m)[1];
  assert.ok(desc.length <= 700, `description is ${desc.length} chars (limit 700)`);
});

test('no source file exceeds the 600-line hard limit', () => {
  const big = sourceFiles(path.join(ROOT, 'scripts')).concat(sourceFiles(path.join(ROOT, 'tests')))
    .map(f => [f, fs.readFileSync(f, 'utf8').split('\n').length]).filter(([, n]) => n > 600);
  assert.deepEqual(big, []);
});
