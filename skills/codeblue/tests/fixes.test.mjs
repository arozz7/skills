// Regression tests for the review findings (each one failed before its fix).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { cb, tmpdir, write, git, gitRepo, readBp } from './helpers.mjs';
import { mergeEngram } from '../scripts/lib/engram.mjs';
import { validate } from '../scripts/lib/reports.mjs';

const JS = { 'src/a.js': 'function a(){return 1}\nmodule.exports={a}\n' };

test('--deepen never shortens a complete repo and still scans', () => {
  const t = tmpdir(); const repo = gitRepo(path.join(t, 'full'), JS, 4);
  const before = git(repo, 'rev-list', '--count', 'HEAD').trim();
  const out = cb(t, 'scan', repo, '--deepen', '--out', path.join(t, 'o'));
  assert.match(out, /already complete/);
  assert.equal(git(repo, 'rev-parse', '--is-shallow-repository').trim(), 'false');
  assert.equal(git(repo, 'rev-list', '--count', 'HEAD').trim(), before);
  assert.ok(readBp(path.join(t, 'o')).nodes.length > 1, 'scan continues after deepening');
});

test('--deepen fetches full history for a shallow clone', () => {
  const t = tmpdir(); const origin = gitRepo(path.join(t, 'origin'), JS, 4);
  const clone = path.join(t, 'clone');
  git(t, 'clone', '-q', '--depth', '1', 'file:///' + origin.replace(/\\/g, '/'), clone);
  assert.equal(git(clone, 'rev-parse', '--is-shallow-repository').trim(), 'true');
  cb(t, 'scan', clone, '--deepen', '--out', path.join(t, 'o'));
  assert.equal(git(clone, 'rev-parse', '--is-shallow-repository').trim(), 'false');
  assert.equal(git(clone, 'rev-list', '--count', 'HEAD').trim(), '4');
});

test('engram merge drops edges whose endpoints were never created (validate stays green)', () => {
  const t = tmpdir();
  const bp = { meta: {}, nodes: [{ id: 'file:r/a.js', kind: 'file' }], edges: [] };
  const frag = { nodes: [
    { id: 'n1', label: 'alpha', file_type: 'code', source_file: 'a.js', source_location: 'L3' },
    { id: 'n2', label: 'alpha docstring', file_type: 'rationale', source_file: 'a.js', source_location: 'L2' },
    { id: 'n3', label: 'beta', file_type: 'code', source_file: 'a.js', source_location: 'L9' },
  ], edges: [
    { source: 'n2', target: 'n1', relation: 'rationale_for', confidence: 'EXTRACTED' },
    { source: 'n1', target: 'n3', relation: 'calls', confidence: 'EXTRACTED' },
  ] };
  const f = write(t, 'frag.json', JSON.stringify(frag));
  const r = mergeEngram(bp, f, 'r');
  assert.equal(r.addedEdges, 1);
  assert.deepEqual(validate(bp, {}), []);
});

test('--exclude is honoured by the scan (globs, commas, repeats)', () => {
  const t = tmpdir();
  const repo = gitRepo(path.join(t, 'ex'), { 'src/a.js': 'function a(){}', 'fixtures/f.js': 'function f(){}', 'testdata/t.js': 'function t(){}', 'src/x.gen.js': 'function g(){}' });
  cb(t, 'scan', repo, '--no-history', '--exclude', '**/fixtures/**,*.gen.js', '--exclude', 'testdata', '--out', path.join(t, 'o'));
  const files = readBp(path.join(t, 'o')).nodes.filter(n => n.kind === 'file').map(n => n.id);
  assert.deepEqual(files, ['file:ex/src/a.js']);
});

test('component ids follow comp:<repo>/<dir>', () => {
  const t = tmpdir(); const repo = gitRepo(path.join(t, 'myrepo'), { 'src/api/x.js': 'function x(){}' });
  cb(t, 'scan', repo, '--no-history', '--out', path.join(t, 'o'));
  assert.ok(readBp(path.join(t, 'o')).nodes.some(n => n.id === 'comp:myrepo/src/api'));
});

test('security: known false positives stay quiet, real ones are masked, ignored files are skipped', () => {
  const t = tmpdir(); const repo = path.join(t, 'sec');
  const secret = 'Zx9' + 'Kq2Lm' + '8Pw4Rt7';
  write(repo, 'src/sides.js', 'const SIDES = 6; const x = foo.eval(); model = get().eval()\n');
  write(repo, '.env.example', 'API_KEY=changeme\n');
  write(repo, 'docs/guide.md', 'never call eval(userInput) in handlers\n');
  write(repo, 'src/mail.js', 'const a = "user@example.com"; const b = "three@0.160.0";\n');
  write(repo, 'src/real.js', `const apiKey = "${secret}";\neval(code)\n`);
  write(repo, 'config.local.toml', `api_key = "${secret}"\n`);
  write(repo, '.gitignore', 'config.local.toml\n');
  gitRepo(repo, {}, 0); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'x');
  const res = JSON.parse(cb(t, 'security', repo, '--json', '--no-history'));
  const at = (f, rule) => res.findings.filter(x => x.file === f && x.rule === rule);
  assert.equal(at('src/sides.js', 'weak-crypto').length, 0, 'SIDES is not DES');
  assert.equal(at('src/sides.js', 'eval').length, 0, '.eval() is not eval()');
  assert.equal(at('.env.example', 'committed-env').length, 0, '.env.example is a template');
  assert.ok(at('docs/guide.md', 'eval').every(f => f.severity === 'low'), 'docs are downgraded');
  assert.equal(res.findings.filter(f => f.rule === 'pii-email').length, 0, 'placeholder emails / versions');
  assert.equal(res.findings.filter(f => f.file === 'config.local.toml').length, 0, 'gitignored + untracked');
  const hit = at('src/real.js', 'hardcoded-secret');
  assert.equal(hit.length, 1);
  assert.ok(!JSON.stringify(res).includes(secret) && !JSON.stringify(res).includes('Pw4Rt7'), 'secret never appears');
  assert.ok(res.score < 100 && typeof res.grade === 'string');
  assert.equal(at('src/real.js', 'eval').length, 1, 'bare eval() is still flagged');
});

test('security: secrets that were committed once are reported from git history', () => {
  const t = tmpdir(); const repo = path.join(t, 'hist');
  const secret = 'Zx9' + 'Kq2Lm' + '8Pw4Rt7';
  gitRepo(repo, { 'src/a.js': 'x=1' }, 1);
  write(repo, 'src/old.js', `const password = "${secret}";\n`); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'add');
  fs.rmSync(path.join(repo, 'src/old.js')); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'remove');
  const res = JSON.parse(cb(t, 'security', repo, '--json'));
  const h = res.findings.find(f => f.rule === 'secret-in-history');
  assert.ok(h, 'history finding');
  assert.match(h.note, /since removed/);
  assert.ok(!JSON.stringify(res).includes(secret));
  assert.equal(JSON.parse(cb(t, 'security', repo, '--json', '--no-history')).findings.some(f => f.rule === 'secret-in-history'), false);
});

test('Rust #[cfg(test)] counts as a direct test; merge commits are not sessions', () => {
  const t = tmpdir(); const repo = path.join(t, 'rs');
  gitRepo(repo, { 'src/lib.rs': 'pub fn add(a:i32,b:i32)->i32{a+b}\n#[cfg(test)]\nmod tests { #[test] fn t(){ assert_eq!(super::add(1,1),2) } }\n', 'src/other.rs': 'pub fn x(){}\n' }, 1);
  git(repo, 'checkout', '-q', '-b', 'feat'); write(repo, 'src/f.rs', 'pub fn f(){}\n'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'feat work');
  git(repo, 'checkout', '-q', 'main'); write(repo, 'src/m.rs', 'pub fn m(){}\n'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'main work');
  git(repo, 'merge', '--no-ff', '-q', '-m', 'Merge pull request #1 from feat', 'feat');
  cb(t, 'scan', repo, '--out', path.join(t, 'o'));
  const bp = readBp(path.join(t, 'o'));
  assert.equal(bp.nodes.find(n => n.id === 'file:rs/src/lib.rs').facts.testStatus, 'direct');
  assert.equal(bp.nodes.find(n => n.id === 'file:rs/src/other.rs').facts.testStatus, 'untested');
  assert.ok(!bp.nodes.some(n => n.kind === 'session' && /Merge pull request/.test(n.subject || '')), 'no merge sessions');
});

test('render: --type/--scope and --view-file work; sequence without --to draws a real call tree', () => {
  const t = tmpdir();
  const repo = gitRepo(path.join(t, 'seq'), {
    'src/api/orders.js': "const { save } = require('../data/store');\napp.get('/orders', (q,r)=>{ save(q) })\n",
    'src/data/store.js': 'function save(o){ return o }\nmodule.exports={save}\n' });
  cb(t, 'scan', repo, '--no-history', '--out', path.join(t, 'o'));
  const f1 = path.join(t, 'a.svg'); cb(t, 'render', '--out', path.join(t, 'o'), '--type', 'architecture', '--file', f1);
  assert.match(fs.readFileSync(f1, 'utf8'), /^<svg/);
  const spec = write(t, 'spec.json', JSON.stringify({ type: 'sequence', scope: 'route:seq:GET /orders' }));
  const f2 = path.join(t, 's.svg'); cb(t, 'render', '--out', path.join(t, 'o'), '--view-file', spec, '--file', f2);
  const svg = fs.readFileSync(f2, 'utf8');
  assert.ok((svg.match(/<rect x=/g) || []).length >= 2, 'at least two participants');
  assert.match(svg, />(import|call)</, 'arrows carry their edge kind');
  assert.match(cb(t, 'render', '--out', path.join(t, 'o'), '--view', '{bad'), /view-file|--type/);
});

test('architecture SVG draws component-to-component connectors', () => {
  const t = tmpdir();
  const repo = gitRepo(path.join(t, 'arch'), {
    'src/api/a.js': "const { s } = require('../data/b');\nfunction x(){ s() }\n", 'src/data/b.js': 'function s(){}\nmodule.exports={s}\n' });
  cb(t, 'scan', repo, '--no-history', '--out', path.join(t, 'o'));
  const f = path.join(t, 'a.svg'); cb(t, 'render', '--out', path.join(t, 'o'), '--type', 'architecture', '--file', f);
  assert.match(fs.readFileSync(f, 'utf8'), /<title>comp:arch\/src\/api \u2192 comp:arch\/src\/data/);
});

test('refresh --pull tolerates repos without a remote, reports drift, and publish never ships local paths', () => {
  const t = tmpdir(); const repo = gitRepo(path.join(t, 'dr'), JS, 1); const o = path.join(t, 'o');
  cb(t, 'scan', repo, '--out', o);
  write(repo, 'src/new.js', 'function fresh(){}\n'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'add new');
  const out = cb(t, 'refresh', '--out', o, '--pull', '--publish', '--host');
  assert.match(out, /Drift report/);
  const report = fs.readdirSync(path.join(o, '.codeblue', 'changes'))[0];
  assert.match(fs.readFileSync(path.join(o, '.codeblue', 'changes', report), 'utf8'), /file:dr\/src\/new\.js/);
  assert.match(cb(t, 'stories', '--out', o), /auto-since-last/);
  const pub = path.join(o, '.codeblue', 'publish');
  assert.ok(fs.existsSync(path.join(pub, '.nojekyll')));
  const html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
  assert.ok(!html.includes(t.replace(/\\/g, '\\\\')) && !html.includes(t.replace(/\\/g, '/')), 'no local absolute path in published viewer');
});

test('auto stories exist and present writes a slide deck', () => {
  const t = tmpdir(); const repo = gitRepo(path.join(t, 'st'), JS, 2); const o = path.join(t, 'o');
  cb(t, 'scan', repo, '--out', o);
  const list = cb(t, 'stories', '--out', o);
  assert.match(list, /auto-tour/);
  const res = cb(t, 'present', '--out', o, '--story', 'auto-tour');
  const deck = res.match(/Slide deck: (.+)/)[1].trim();
  assert.match(fs.readFileSync(deck, 'utf8'), /<section/);
  assert.match(cb(t, 'present', '--out', o, '--story', 'nope'), /No story 'nope'/);
});
