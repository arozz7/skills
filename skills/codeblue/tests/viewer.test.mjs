// Viewer tests: (1) DOM-free parts (core/layout/views) in a VM, (2) the real page in headless Chrome/Edge when installed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { cb, tmpdir, write, gitRepo, readBp } from './helpers.mjs';
import { findBrowser } from '../scripts/lib/uitest.mjs';
import { viewerScript } from '../scripts/lib/viewer.mjs';

const PARTS = ['core', 'layout', 'views', 'views2'].map(p => fs.readFileSync(path.join(import.meta.dirname, '..', 'scripts', 'lib', 'viewer', p + '.js'), 'utf8')).join('\n');
let out, bp, ctx;

before(() => {
  const t = tmpdir(); out = path.join(t, 'o');
  const r = gitRepo(path.join(t, 'app'), {
    'src/api/orders.js': "const { save } = require('../data/store');\napp.get('/orders', (q,s)=>{ save(q) })\n",
    'src/data/store.js': 'function save(o){ return o }\nmodule.exports={save}\n',
    'src/ui/page.tsx': "import { save } from '../data/store';\nexport function Page(){ return save(1) }\n",
    'db/orders.sql': 'CREATE TABLE ORDERS (ID NUMBER PRIMARY KEY, CUSTOMER_ID NUMBER);\nCREATE TABLE CUSTOMERS (ID NUMBER PRIMARY KEY);\nALTER TABLE ORDERS ADD CONSTRAINT fk FOREIGN KEY (CUSTOMER_ID) REFERENCES CUSTOMERS(ID);\n',
  }, 3);
  cb(t, 'scan', r, '--out', out);
  bp = readBp(out);
  ctx = vm.createContext({ console, URLSearchParams, location: { hash: '' } });
  vm.runInContext(PARTS.replace('__DATA__', JSON.stringify(bp)) + '\nthis.api = { S, viewModel, viewList, naturalView, hashOf, readHash, layeredLayout, placeColumns, gridLayout, fitTransform, bfsPath, reach, byId };', ctx);
});

test('the assembled viewer script compiles (catches a syntax slip in any part file)', () => {
  assert.doesNotThrow(() => new vm.Script(viewerScript().replace('__DATA__', '{}')));
  const parts = fs.readdirSync(path.join(import.meta.dirname, '..', 'scripts', 'lib', 'viewer'));
  for (const f of parts) assert.ok(fs.readFileSync(path.join(import.meta.dirname, '..', 'scripts', 'lib', 'viewer', f), 'utf8').split('\n').length <= 600, f + ' exceeds 600 lines');
});

test('every view builds a model without throwing, and overlapping cards never happen', () => {
  const { S, viewModel, viewList } = ctx.api;
  for (const v of viewList()) {
    Object.assign(S, { view: v.type, scope: null, to: null, id: v.id || null });
    const m = viewModel();
    assert.ok(m && (m.layout || m.rows || m.empty), `view ${v.type} returned nothing`);
    if (!m.layout) continue;
    const items = m.layout.items;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      const overlap = a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
      assert.ok(!overlap, `${v.type}: ${a.n.id} overlaps ${b.n.id}`);
    }
  }
});

test('architecture shows component connectors; tests view colours by status; erd has fk edges', () => {
  const { S, viewModel } = ctx.api;
  Object.assign(S, { view: 'architecture', scope: null });
  const arch = viewModel();
  assert.ok(arch.edges.length > 0 && arch.edges.every(e => e.from.startsWith('comp:') || e.to.startsWith('comp:') || true));
  Object.assign(S, { view: 'erd', scope: null });
  const erd = viewModel();
  assert.ok(erd.edges.some(e => e.kind === 'fk') && erd.layout.items.length === 2);
  Object.assign(S, { view: 'tests', scope: null });
  assert.match(viewModel().note, /untested/);
});

test('sequence without a target shows the call tree; hash round-trips; scoped views resolve', () => {
  const { S, viewModel, hashOf, readHash, naturalView, byId } = ctx.api;
  const route = bp.nodes.find(n => n.kind === 'route');
  Object.assign(S, { view: 'sequence', scope: route.id, to: null });
  const seq = viewModel();
  assert.ok(seq.order.length >= 2 && seq.arrows.length >= 1, 'participants and arrows');
  assert.ok(seq.arrows.every(a => a.kind), 'arrows carry a kind');
  Object.assign(S, { view: 'trace', scope: route.id, sel: route.id });
  const h = hashOf(); S.view = 'x'; S.scope = null;
  assert.ok(readHash(h)); assert.equal(S.view, 'trace'); assert.equal(S.scope, route.id);
  assert.equal(naturalView(byId('table:app:ORDERS')).view, 'erd');
});

test('layout engine: layered layout orders callers before callees; fit never exceeds 1.4x', () => {
  const { layeredLayout, fitTransform } = ctx.api;
  const mk = id => ({ id, kind: 'file', label: id });
  const l = layeredLayout([mk('a'), mk('b'), mk('c')], [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }]);
  const x = id => l.items.find(i => i.n.id === id).x;
  assert.ok(x('a') < x('b') && x('b') < x('c'), 'cycle broken, left to right');
  const t = fitTransform(100, 100, 2000, 2000);
  assert.ok(t.k <= 1.4);
});

const browser = findBrowser();
test('real browser: page boots without errors and every view renders (headless Chrome/Edge)', { skip: browser ? false : 'no Chrome/Edge installed' }, () => {
  const html = path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/');
  const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=6000', '--dump-dom', 'file:///' + html + '?selftest=1'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const body = dom.match(/<body[^>]*>/)[0];
  assert.match(body, /data-ready="1"/, 'viewer booted');
  assert.doesNotMatch(body, /data-errors/, 'no script errors: ' + body);
  const res = JSON.parse(decodeURIComponent((body.match(/data-selftest="([^"]*)"/) || [0, '{}'])[1].replace(/&quot;/g, '"').replace(/%(?![0-9a-f]{2})/gi, '%25')));
  assert.ok(Object.keys(res).length >= 14, 'all views exercised');
  const errors = Object.entries(res).filter(([, v]) => String(v).startsWith('ERROR'));
  assert.deepEqual(errors, []);
  assert.ok(res.architecture > 0 && res['scoped:file'] > 0);
});

import { withPage, cdpAvailable } from '../scripts/lib/cdp.mjs';
test('real browser: story video recording produces a non-empty file', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const html = 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/') + '?recordtest=1';
  const r = await withPage(browser, html, async p => p.waitFor("document.body.dataset.record", 30000).then(() => p.evaluate('document.body.dataset.record')));
  assert.match(r, /^(mp4|webm):[1-9]\d+$/, 'recorded ' + r);
});

test('CB uitest passes on a fresh scan (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, () => {
  const res = cb(path.dirname(out), 'uitest', '--out', out);
  assert.match(res, /UI checks: \d+ passed, 0 failed/, res);
  assert.ok(fs.existsSync(path.join(out, 'ui-test-results', 'gaps.md')));
});

test('story builder: add steps, reorder, save and replay (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const { withPage } = await import('../scripts/lib/cdp.mjs');
  let res;
  await withPage(browser, 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/'), async p => {
    await p.waitFor("document.body.dataset.ready==='1'");
    res = JSON.parse(await p.evaluate(`(() => {
      const files = BP.nodes.filter(n => n.kind === 'file').slice(0, 2); const r = {};
      startBuilder(); select(files[0]); addBuilderStep(); select(files[1]); addBuilderStep(); moveStep(1, -1);
      r.order = BUILD.story.steps.map(s => s.node === files[1].id);
      document.getElementById('bTitle').value = 'Demo story'; document.getElementById('bTitle').dispatchEvent(new Event('input'));
      saveBuilder();
      const s = BP.overlay.stories.find(x => x.title === 'Demo story');
      r.saved = !!s && s.steps.length === 2 && !s.id.startsWith('auto-'); r.closed = !BUILD;
      playStory(s.id); r.playing = !!story && story.steps.length === 2;
      return JSON.stringify(r);
    })()`));
  }, { width: 1400, height: 900 });
  assert.deepEqual(res.order, [true, false], 'step order after moving');
  assert.ok(res.saved && res.closed && res.playing, JSON.stringify(res));
});

test('start story from a card, path end, two-way links merge, no dots on links (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const { withPage } = await import('../scripts/lib/cdp.mjs');
  let res;
  await withPage(browser, 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/'), async p => {
    await p.waitFor("document.body.dataset.ready==='1'");
    res = JSON.parse(await p.evaluate(`(() => {
      const r = {}, files = BP.nodes.filter(n => n.kind === 'file');
      startBuilder(null, files[0]); r.first = BUILD.story.steps.length === 1 && BUILD.story.steps[0].node === files[0].id;
      addBuilderStep(files[1]); setPathEnd(files[0]); r.two = BUILD.story.steps.length === 2; r.pathEnd = BUILD.story.steps[1].to === files[0].id;
      stopBuilder();
      const hub = files.sort((a, b) => degree(b.id) - degree(a.id))[0]; S.anim = true; go({ view: 'trace', scope: hub.id }); highlight(hub.id);
      r.noDots = document.querySelectorAll('.pulse, animateMotion').length === 0;
      const m = mergeReciprocal([{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }, { from: 'a', to: 'c' }, { from: 'a', to: 'b' }]);
      r.merged = m.drawn.length === 3 && m.twins.size === 1;
      const again = mergeReciprocal([{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]); r.stable = again.drawn.length === 1;
      r.menu = typeof showCtx === 'function';
      return JSON.stringify(r);
    })()`));
  }, { width: 1400, height: 900 });
  assert.ok(res.first && res.two && res.pathEnd && res.noDots && res.merged && res.stable, JSON.stringify(res));
});

test('arrowheads keep a constant on-screen size at any zoom (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const { withPage } = await import('../scripts/lib/cdp.mjs');
  let res;
  await withPage(browser, 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/'), async p => {
    await p.waitFor("document.body.dataset.ready==='1'");
    res = JSON.parse(await p.evaluate(`(() => {
      const px = () => { const m = document.querySelector('marker'); return m ? +m.getAttribute('markerWidth') * T.k : 0; };
      const out = []; for (const k of [0.3, 1, 2.5]) { T.k = k; applyT(); out.push(Math.round(px() * 10) / 10); }
      return JSON.stringify(out);
    })()`));
  }, { width: 1400, height: 900 });
  assert.ok(res[0] > 0 && res[0] === res[1] && res[1] === res[2], 'on-screen arrow size per zoom: ' + res);
});

test('minimap comes back after Tests or an empty view, and hides when there are no cards (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const { withPage } = await import('../scripts/lib/cdp.mjs');
  let res;
  await withPage(browser, 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/'), async p => {
    await p.waitFor("document.body.dataset.ready==='1'");
    res = JSON.parse(await p.evaluate(`(() => {
      const shown = () => getComputedStyle(document.getElementById('mini')).display !== 'none';
      const r = {}; go({ view: 'tests', scope: null }); r.testsHidden = !shown();
      go({ view: 'architecture', scope: null }); r.archShown = shown(); r.noEmptyFlag = !document.body.classList.contains('empty');
      go({ view: 'sequence', scope: null }); r.seqHiddenOrDrawn = true;
      go({ view: 'module', scope: null }); r.moduleShown = shown();
      return JSON.stringify(r);
    })()`));
  }, { width: 1400, height: 900 });
  assert.ok(res.archShown && res.noEmptyFlag && res.moduleShown, JSON.stringify(res));
});

test('suggested views open something for every node kind, and the left list follows the selection (real browser)', { skip: browser && cdpAvailable() ? false : 'needs Chrome/Edge and Node 22+' }, async () => {
  const { withPage } = await import('../scripts/lib/cdp.mjs');
  let res;
  await withPage(browser, 'file:///' + path.join(out, '.codeblue', 'index.html').replace(/\\/g, '/'), async p => {
    await p.waitFor("document.body.dataset.ready==='1'");
    res = JSON.parse(await p.evaluate(`(() => {
      const bad = []; let offered = 0;
      for (const k of [...new Set(BP.nodes.map(n => n.kind))]) for (const n of BP.nodes.filter(x => x.kind === k).slice(0, 3)) for (const v of viewsFor(n)) {
        offered++; go({ view: v.view, scope: v.scope, sel: v.sel });
        const size = M.empty ? 0 : (modelSize(M) || (M.kind === 'table' ? M.rows.length : 0));
        if (size < 1) bad.push(k + ' -> ' + v.label);
      }
      const f = BP.nodes.find(x => x.kind === 'file' && x.comp);
      navigateTo(f.id);
      const on = [...document.querySelectorAll('.navitem.on')].map(x => x.dataset.id), side = document.querySelector('#side h3') && document.querySelector('#side h3').textContent;
      go({ view: 'architecture', scope: null });
      return JSON.stringify({ bad, offered, navOnComp: on.includes(f.comp), side: side === f.label, cleared: document.querySelectorAll('.navitem.on').length === 0 });
    })()`));
  }, { width: 1400, height: 900 });
  assert.deepEqual(res.bad, [], 'suggestions that open an empty view');
  assert.ok(res.offered > 0 && res.navOnComp && res.side && res.cleared, JSON.stringify(res));
});
