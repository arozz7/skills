// CodeBlue smoke tests — node --test. Builds a fixture repo, scans it,
// exercises digest/query/validate/security/render and overlay merge.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { testSourcePair, isTestFile, withMethodTests } from '../scripts/lib/enrich.mjs';

const CLI = path.join(import.meta.dirname, '..', 'scripts', 'codeblue.mjs');
let tmp, repo, out;

function cb(...args) {
  try {
    return execFileSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: tmp });
  } catch (e) {
    // CLI exits 1 on purpose for validate failures / --fail-on; return its stdout.
    if (e.stdout !== undefined) return e.stdout;
    throw e;
  }
}

before(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-test-'));
  repo = path.join(tmp, 'demo');
  out = path.join(tmp, 'work');
  fs.mkdirSync(path.join(repo, 'src', 'api'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'src', 'data'), { recursive: true });
  fs.mkdirSync(path.join(repo, 'src', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'src', 'api', 'orders.js'), `
const express = require('express');
const app = express();
const { saveOrder } = require('../data/store');
app.get('/orders', (req, res) => { res.json(saveOrder(req.query)); });
app.post('/orders', (req, res) => { saveOrder(req.body); });
module.exports = app;
`);
  fs.writeFileSync(path.join(repo, 'src', 'data', 'store.js'), `
function saveOrder(order) { return { id: 1, ...order }; }
function loadOrder(id) { return { id }; }
module.exports = { saveOrder, loadOrder };
`);
  fs.writeFileSync(path.join(repo, 'src', 'ui', 'page.tsx'), `
import { loadOrder } from '../data/store';
export function Page() { return <div>{loadOrder(1).id}</div>; }
`);
  fs.writeFileSync(path.join(repo, 'schema.prisma'), `
model Order {
  id    Int    @id
  total Float
}
model Customer {
  id Int @id
}
`);
  // Secret values assembled at runtime so they survive write-time redaction.
  const fakePass = 'hunter' + '2token' + '1234567890';
  fs.writeFileSync(path.join(repo, '.env'), `API_KEY=***\n`);
  fs.writeFileSync(path.join(repo, 'src', 'leak.py'), `
password = "${fakePass}"\ndef run(): pass
`);
});

after(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

test('scan builds a blueprint with nodes and edges', () => {
  const stdout = cb('scan', repo, '--out', out, '--no-history');
  assert.match(stdout, /Scanned 1 repo/);
  const bp = JSON.parse(fs.readFileSync(path.join(out, '.codeblue', 'blueprint.json'), 'utf8'));
  const kinds = new Set(bp.nodes.map(n => n.kind));
  for (const k of ['repo', 'comp', 'file', 'route', 'table', 'sym']) assert.ok(kinds.has(k), `missing kind ${k}`);
  assert.ok(bp.nodes.some(n => n.id === 'route:demo:GET /orders'));
  assert.ok(bp.nodes.some(n => n.id === 'table:demo:Order'));
  assert.ok(bp.edges.some(e => e.kind === 'import'));
  assert.ok(fs.existsSync(path.join(out, '.codeblue', 'index.html')));
});

test('overlay merge + validate round-trip', () => {
  fs.writeFileSync(path.join(out, '.codeblue', 'overlay.json'), JSON.stringify({
    summaries: { 'file:demo/src/data/store.js': 'Order persistence helpers' },
    links: [{ from: 'file:demo/src/ui/page.tsx', to: 'table:demo:Order', kind: 'reads', note: 'via store' }],
    diagrams: [{ id: 'd1', title: 'Order flow', steps: [{ node: 'route:demo:GET /orders', to: 'file:demo/src/data/store.js', text: 'GET hits store' }] }],
    stories: [{ id: 'order-story', title: 'Order story', steps: [{ node: 'route:demo:GET /orders', text: 'start here' }] }],
  }));
  assert.match(cb('validate', '--out', out), /OK/);
  cb('build', '--out', out);
  const bp = JSON.parse(fs.readFileSync(path.join(out, '.codeblue', 'blueprint.json'), 'utf8'));
  const n = bp.nodes.find(x => x.id === 'file:demo/src/data/store.js');
  assert.equal(n.summary, 'Order persistence helpers');
  // bad overlay reference must fail validation (cb() returns stdout on exit 1)
  fs.writeFileSync(path.join(out, '.codeblue', 'overlay.json'), JSON.stringify({ summaries: { 'file:nope.js': 'x' } }));
  assert.match(cb('validate', '--out', out), /unknown node/);
  // restore a valid overlay with a story for later tests
  fs.writeFileSync(path.join(out, '.codeblue', 'overlay.json'), JSON.stringify({
    summaries: {}, links: [],
    diagrams: [],
    stories: [{ id: 'order-story', title: 'Order story', steps: [{ node: 'route:demo:GET /orders', text: 'start here' }] }],
  }));
  cb('build', '--out', out);
});

test('query resolves fuzzy terms and traces callers', () => {
  cb('build', '--out', out);
  const q = cb('query', 'saveOrder', '--out', out, '--callers');
  assert.match(q, /used by/);
  const t = cb('query', 'orders.js', '--out', out, '--to', 'store.js');
  assert.match(t, /Path to|No path/);
});

test('security finds and redacts the planted secrets', () => {
  const res = JSON.parse(cb('security', repo, '--json'));
  const rules = new Set(res.findings.map(f => f.rule));
  assert.ok(rules.has('committed-env'), 'should flag .env');
  assert.ok(rules.has('hardcoded-secret'), 'should flag password literal');
  const secret = 'hunter' + '2token' + '1234567890';
  for (const f of res.findings) {
    assert.ok(!f.snippet.includes(secret), 'snippet must be masked');
    assert.ok(!f.snippet.includes('567890'), 'the tail of a secret must never be shown');
  }
  assert.equal(typeof res.score, 'number', 'JSON output carries a score');
});

test('render writes an SVG file', () => {
  const file = path.join(tmp, 'arch.svg');
  cb('render', '--out', out, '--view', '{"type":"architecture"}', '--file', file);
  const svg = fs.readFileSync(file, 'utf8');
  assert.match(svg, /^<svg/);
  assert.match(svg, /CodeBlue/);
});

test('digest and stories produce markdown', () => {
  assert.match(cb('digest', '--out', out), /# CodeBlue digest/);
  assert.match(cb('stories', '--out', out), /order-story/);
});

test('test-source mapping covers common naming conventions', () => {
  const files = ['src/Foo.java', 'src/foo.py', 'src/bar.ts', 'src/baz.rs', 'tests/test_foo.py'];
  assert.equal(testSourcePair('src/FooTest.java', files), 'src/Foo.java');
  assert.equal(testSourcePair('tests/test_foo.py', files), 'src/foo.py');
  assert.equal(testSourcePair('src/bar.test.ts', files), 'src/bar.ts');
  assert.equal(testSourcePair('src/baz_tests.rs', files), 'src/baz.rs');
  assert.equal(testSourcePair('src/orphan.py', files), null);
  assert.ok(isTestFile('tests/test_foo.py'));
  assert.ok(isTestFile('src/bar.test.ts'));
  assert.ok(!isTestFile('src/foo.py'));
});

test('method coverage marks symbols referenced in test sources', () => {
  const bp = { nodes: [
    { id: 'file:r/a.py', kind: 'file', facts: { testsDirect: ['file:r/test_a.py'], testStatus: 'direct' } },
    { id: 'file:r/test_a.py', kind: 'file' },
    { id: 'sym:r/a.py#alpha', kind: 'sym', file: 'file:r/a.py', label: 'alpha' },
    { id: 'sym:r/a.py#beta', kind: 'sym', file: 'file:r/a.py', label: 'beta' },
  ], edges: [] };
  const srcs = { 'file:r/test_a.py': 'def test_alpha():\n    assert alpha()\n' };
  const res = withMethodTests(bp, f => srcs[f.id] || null);
  assert.equal(res.total, 2);
  assert.equal(res.covered, 1);
  const alpha = bp.nodes.find(n => n.id.endsWith('#alpha'));
  const beta = bp.nodes.find(n => n.id.endsWith('#beta'));
  assert.equal(alpha.facts.test, 'covered');
  assert.equal(beta.facts.test, 'not-covered');
});