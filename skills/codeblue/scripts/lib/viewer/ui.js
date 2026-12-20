// ===== ui: navigation, menus, palette, inspector, filters, keyboard =====
const $ = id => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
let pathMode = false, pathFrom = null, walkMode = false;

function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2200); }

// ----- navigation -----
function go(spec, opts = {}) {
  if (!opts.noHist) HIST.push({ view: S.view, scope: S.scope, to: S.to, id: S.id, sel: S.sel });
  S.extra = 0;
  Object.assign(S, { view: spec.view, scope: spec.scope === undefined ? null : spec.scope, to: spec.to || null, id: spec.id || null, sel: spec.sel === undefined ? null : spec.sel });
  location.hash = hashOf(); renderView(); if (S.sel) { const n = byId(S.sel); if (n) { openSide(n); centerOn(S.sel, Math.max(T.k, .7)); } } else closeSide();
}
function back() { const p = HIST.pop(); if (!p) { toast('Nothing to go back to'); return; } go(p, { noHist: true }); }
function renderView() { CUT = 0; M = viewModel(); if (M) M.cut = CUT; draw(); fit(false); syncChrome(); }
function drill(n) { const s = naturalView(n); go({ ...s, sel: s.view === 'module' && n.kind !== 'comp' ? n.id : null }); }
function navigateTo(id) {
  const n = byId(id); if (!n) return;
  if (POS.has(id)) { select(n); centerOn(id, Math.max(T.k, .9)); return; }
  const s = naturalView(n); go({ ...s, sel: n.id });
}
function select(n) { S.sel = n.id; applySel(); openSide(n); location.hash = hashOf(); setStatus(); }
function onCard(n) {
  if (pathMode) { if (!pathFrom) { pathFrom = n.id; select(n); toast('Path: now click the destination card'); return; } showPath(bfsPath(pathFrom, n.id)); pathFrom = null; pathMode = false; $('pathBtn').classList.remove('on'); select(n); return; }
  if (walkMode) { walkTo(n.id); return; }
  select(n);
}
function closeSide() { $('side').classList.remove('open'); }

// ----- generic dropdown menu -----
function openMenu(anchor, items) {
  closeMenus(); const m = el('div', 'menu'); m.id = 'menu';
  for (const it of items) {
    if (it.sep) { m.appendChild(el('div', 'sep')); continue; }
    if (it.head) { m.appendChild(el('div', 'mhead', esc(it.head))); continue; }
    const b = el('button', it.on ? 'on' : '', (it.check != null ? '<i class="chk">' + (it.check ? '\u2713' : '') + '</i>' : '') + '<span>' + esc(it.label) + '</span>' + (it.desc ? '<small>' + esc(it.desc) + '</small>' : ''));
    b.onclick = ev => { ev.stopPropagation(); if (!it.keep) closeMenus(); it.run(); if (it.keep) openMenu(anchor, items); };
    m.appendChild(b);
  }
  document.body.appendChild(m); const r = anchor.getBoundingClientRect();
  m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = (r.bottom + 4) + 'px';
}
function closeMenus() { const m = $('menu'); if (m) m.remove(); hideCtx(); }
addEventListener('click', e => { if (!e.target.closest('#menu')) closeMenus(); });

// ----- top bar -----
function syncChrome() {
  const v = viewList().find(x => x.type === S.view && (x.type !== 'custom' || x.id === S.id));
  $('viewBtn').innerHTML = esc(v ? v.label : S.view) + ' <small>\u25BE</small>';
  $('overlayBtn').classList.toggle('on', S.overlay !== 'none'); $('overlayBtn').innerHTML = (S.overlay === 'none' ? 'Overlay' : 'Overlay: ' + S.overlay) + ' <small>\u25BE</small>';
  const nf = S.hideEdge.size + S.hideLayer.size + (S.hideTests ? 1 : 0); $('filterBtn').classList.toggle('on', nf > 0); $('filterBtn').innerHTML = 'Filter' + (nf ? ' (' + nf + ')' : '') + ' <small>\u25BE</small>';
  renderLegend(); setStatus();
}
$('viewBtn').onclick = e => { e.stopPropagation(); openMenu($('viewBtn'), viewList().map(v => ({ label: v.label, desc: v.desc, on: v.type === S.view && (v.type !== 'custom' || v.id === S.id), run: () => go({ view: v.type, scope: S.scope, id: v.id }) }))); };
$('overlayBtn').onclick = e => { e.stopPropagation(); openMenu($('overlayBtn'), [['none', 'None', ''], ['recent', 'Recent work', 'touched in the last 14 days'], ['ai', 'AI-authored', 'AI share 50% or more'], ['security', 'Security risk', 'files with findings'], ['hotspot', 'Hotspots', 'change frequency x coupling'], ['coverage', 'Test coverage', 'tested / indirect / untested'], ['community', 'Communities', 'colour by detected cluster']].map(o => ({ label: o[1], desc: o[2], on: S.overlay === o[0], run: () => { S.overlay = o[0]; location.hash = hashOf(); draw(); syncChrome(); } }))); };
$('filterBtn').onclick = e => {
  e.stopPropagation();
  const layers = LAYERS.filter(l => BP.nodes.some(n => n.layer === l));
  const kinds = [...new Set(BP.edges.map(x => x.kind))].filter(k => k in EDGE).sort();
  openMenu($('filterBtn'), [{ head: 'Layers' }, ...layers.map(l => ({ label: l, check: !S.hideLayer.has(l), keep: true, run: () => { S.hideLayer.has(l) ? S.hideLayer.delete(l) : S.hideLayer.add(l); renderView(); } })),
    { sep: 1 }, { head: 'Nodes' }, { label: 'Test files', check: !S.hideTests, keep: true, run: () => { S.hideTests = !S.hideTests; renderView(); } },
    { sep: 1 }, { head: 'Relations' }, ...kinds.map(k => ({ label: k, check: !S.hideEdge.has(k), keep: true, run: () => { S.hideEdge.has(k) ? S.hideEdge.delete(k) : S.hideEdge.add(k); renderView(); } })),
    { sep: 1 }, { head: 'Links' }, { label: 'Animate links', check: S.anim, keep: true, run: () => { S.anim = !S.anim; try { localStorage.setItem('cb-anim', S.anim ? '1' : '0'); } catch (e) {} document.body.classList.toggle('noanim', !S.anim); } },
    { sep: 1 }, { label: 'Depth: ' + S.depth + ' (click to change)', keep: true, run: () => { S.depth = S.depth >= 5 ? 1 : S.depth + 1; renderView(); } }]);
};
$('exportBtn').onclick = e => { e.stopPropagation(); openMenu($('exportBtn'), [{ label: 'SVG', desc: 'vector, current view', run: () => exportSvg() }, { label: 'PNG', desc: 'image, current view', run: () => exportPng() }, { label: 'JSON', desc: 'nodes and edges in view', run: () => exportJson() }, { label: 'Video of a story', desc: 'WebM, or MP4 if the browser can', run: () => exportVideo() }, { label: 'Copy link', desc: 'deep link to this view', run: () => { navigator.clipboard && navigator.clipboard.writeText(location.href); toast('Link copied'); } }]); };
$('fitBtn').onclick = () => fit(true, true); $('more').onclick = () => { S.extra += 60; renderView(); }; $('zoomIn').onclick = () => zoomAt(1.3); $('zoomOut').onclick = () => zoomAt(1 / 1.3);
$('backBtn').onclick = back; $('helpBtn').onclick = () => $('help').classList.toggle('on');
$('themeBtn').onclick = toggleTheme;
$('searchBtn').onclick = openPalette;
function toggleTheme() { document.body.classList.toggle('light'); try { localStorage.setItem('cb-theme', document.body.classList.contains('light') ? 'light' : 'dark'); } catch (e) { /* storage blocked */ } }

// ----- status bar + breadcrumb -----
function crumbs() {
  const n = byId(S.sel) || byId(S.scope); if (!n) return '<span class="crumb">' + esc((BP.meta.repos || []).join(' + ')) + '</span>';
  const parts = []; const r = repoOf(n); if (r) parts.push(['repo:' + r, r]);
  const c = compOf(n); if (c) parts.push([c.id, c.label]); if (n.kind === 'file' || n.kind === 'sym') { const f = fileOf(n); if (f) parts.push([f.id, f.label]); }
  if (n.kind !== 'file' && n.kind !== 'comp' && n.kind !== 'repo') parts.push([n.id, n.label]);
  return parts.map(p => '<a class="crumb" data-go="' + esc(p[0]) + '">' + esc(short(p[1], 28)) + '</a>').join('<span class="sepc">\u203A</span>');
}
function setStatus() {
  if (!$('crumbs')) return;
  $('crumbs').innerHTML = crumbs();
  $('crumbs').querySelectorAll('[data-go]').forEach(a => a.onclick = () => navigateTo(a.dataset.go));
  const shown = modelSize(M);
  $('counts').textContent = M && M.kind === 'table' ? shown + ' files \u00b7 ' + M.note : M && M.layout ? shown + (M.kind === 'sequence' ? ' participants' : M.kind === 'waterfall' ? ' calls' : ' cards') + ' \u00b7 ' + (M.edges || []).length + ' links' + (M.note ? ' \u00b7 ' + M.note : '') : '';
  $('title').textContent = (M && M.title) || '';
  const more = $('more'); more.style.display = M && M.cut ? 'inline-block' : 'none'; if (M && M.cut) more.textContent = 'Show ' + Math.min(M.cut, 60) + ' more (' + M.cut + ' hidden)';
}
function renderLegend() {
  const lg = $('legend'); if (!M || !M.layout) { lg.innerHTML = ''; return; }
  const kinds = [...new Set(M.layout.items.map(i => i.n.kind))];
  const ek = {}; (M.edges || []).forEach(e => ek[e.kind] = (ek[e.kind] || 0) + 1);
  for (const k of S.hideEdge) ek[k] = ek[k] || 0;
  lg.innerHTML = kinds.map(k => '<span><i style="background:' + (KIND[k] || ['#777'])[0] + '"></i>' + esc((KIND[k] || [0, k])[1]) + '</span>').join('') + '<b></b>' +
    Object.keys(ek).filter(k => k in EDGE).map(k => '<a class="ek' + (S.hideEdge.has(k) ? ' off' : '') + '" data-ek="' + k + '" title="click to hide / show"><u style="background:' + EDGE[k] + '"></u>' + k + ' ' + ek[k] + '</a>').join('');
  lg.querySelectorAll('[data-ek]').forEach(a => a.onclick = () => { const k = a.dataset.ek; S.hideEdge.has(k) ? S.hideEdge.delete(k) : S.hideEdge.add(k); renderView(); });
}

// ----- command palette -----
function openPalette() {
  const p = $('palette'); p.classList.add('on'); const inp = $('pq'); inp.value = ''; inp.focus(); renderPalette('');
}
function renderPalette(q) {
  const list = $('presults'); list.innerHTML = ''; q = q.trim().toLowerCase();
  let res;
  if (!q) res = [...viewList().map(v => ({ t: 'view', v })), ...BP.overlay.stories.map(s => ({ t: 'story', s }))].slice(0, 16);
  else {
    const toks = q.split(/\s+/), score = n => { const l = String(n.label).toLowerCase(), id = n.id.toLowerCase(); if (!toks.every(t => l.includes(t) || id.includes(t))) return 0; return (l === q ? 100 : l.startsWith(q) ? 60 : l.includes(q) ? 40 : 10) + Math.min(10, degree(n.id) / 4); };
    res = BP.nodes.filter(n => n.kind !== 'commit').map(n => [n, score(n)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 14).map(x => ({ t: 'node', n: x[0] }));
    res = res.concat(viewList().filter(v => v.label.toLowerCase().includes(q)).map(v => ({ t: 'view', v })));
  }
  if (!res.length) list.innerHTML = '<div class="pempty">No match. Try part of a file name, route, table or symbol.</div>';
  res.forEach((r, i) => {
    const d = el('div', 'pitem' + (i === 0 ? ' on' : ''));
    if (r.t === 'node') d.innerHTML = '<i style="background:' + color(r.n) + '"></i><b>' + esc(r.n.label) + '</b><small>' + esc((KIND[r.n.kind] || [0, r.n.kind])[1]) + ' \u00b7 ' + esc(short(relPath(r.n), 46)) + '</small>';
    else if (r.t === 'view') d.innerHTML = '<i style="background:#7aa2f7"></i><b>' + esc(r.v.label) + '</b><small>view \u00b7 ' + esc(r.v.desc) + '</small>';
    else d.innerHTML = '<i style="background:#bb9af7"></i><b>' + esc(r.s.title) + '</b><small>story \u00b7 ' + r.s.steps.length + ' steps</small>';
    d.onclick = () => runPalette(r); d.onmouseenter = () => { list.querySelectorAll('.on').forEach(x => x.classList.remove('on')); d.classList.add('on'); }; d._r = r; list.appendChild(d);
  });
}
function runPalette(r) { $('palette').classList.remove('on'); if (r.t === 'node') navigateTo(r.n.id); else if (r.t === 'view') go({ view: r.v.type, scope: S.scope, id: r.v.id }); else playStory(r.s.id); }
$('pq').addEventListener('input', e => renderPalette(e.target.value));
$('pq').addEventListener('keydown', e => {
  const items = [...$('presults').children].filter(x => x._r), i = items.findIndex(x => x.classList.contains('on'));
  if (e.key === 'Escape') $('palette').classList.remove('on');
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); items.forEach(x => x.classList.remove('on')); if (items[j]) { items[j].classList.add('on'); items[j].scrollIntoView({ block: 'nearest' }); } }
  else if (e.key === 'Enter' && items[i]) runPalette(items[i]._r);
});
$('palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') $('palette').classList.remove('on'); });

// ----- left navigation -----
function buildNav(filter = '') {
  const f = filter.toLowerCase(), nav = $('navlist'); nav.innerHTML = '';
  const sect = (title, nodes, open, fmt) => {
    nodes = nodes.filter(n => !f || String(n.label).toLowerCase().includes(f)); if (!nodes.length) return;
    const d = el('details'); d.open = open || !!f; d.innerHTML = '<summary>' + title + '<span class="cnt">' + nodes.length + '</span></summary>';
    nodes.slice(0, 80).forEach(n => { const it = el('div', 'navitem', '<i style="background:' + color(n) + '"></i>' + esc(fmt ? fmt(n) : n.label)); it.title = n.id; it.dataset.id = n.id; it.onclick = () => (n.kind === 'repo' ? go({ view: 'architecture', scope: n.id, sel: n.id }) : navigateTo(n.id)); d.appendChild(it); });
    if (nodes.length > 80) d.appendChild(el('div', 'navmore', '+' + (nodes.length - 80) + ' more: use search'));
    nav.appendChild(d);
  };
  const K = k => BP.nodes.filter(n => n.kind === k);
  sect('REPOSITORIES', K('repo'), true); sect('COMPONENTS', K('comp').sort((a, b) => degree(b.id) - degree(a.id)), true, n => n.label);
  sect('ENTRY POINTS', K('route'), false); sect('DATABASE ASSETS', K('table'), false, n => (n.isView ? '\u25a4 ' : '') + n.label);
  sect('STATE MACHINES', K('fsm'), false); sect('SCHEDULED JOBS', [...K('folder'), ...K('job')], false); sect('DATA SOURCES', K('ds'), false);
  sect('TOPICS & QUEUES', K('topic'), false); sect('EXTERNAL SERVICES', K('ext'), false); sect('PACKAGES', K('pkg').sort((a, b) => degree(b.id) - degree(a.id)), false);
  const st = BP.overlay.stories; if (st.length && !f) { const d = el('details'); d.open = true; d.innerHTML = '<summary>STORIES<span class="cnt">' + st.length + '</span></summary>'; st.forEach(s => { const it = el('div', 'navitem', '<i style="background:#bb9af7"></i>' + esc(s.title) + (s.auto ? ' <small>auto</small>' : '')); it.onclick = () => playStory(s.id); d.appendChild(it); }); nav.appendChild(d); }
}
// Mark the list entry for the selection (or its component / machine), open its section and scroll it into view.
function markNav() {
  const nav = $('navlist'); if (!nav) return;
  nav.querySelectorAll('.navitem.on').forEach(x => x.classList.remove('on'));
  const n = byId(S.sel || S.scope); if (!n) return;
  for (const id of [n.id, n.kind === 'state' ? n.machine : null, (compOf(n) || {}).id, repoOf(n) ? 'repo:' + repoOf(n) : null]) {
    if (!id) continue; const it = [...nav.querySelectorAll('.navitem')].find(x => x.dataset.id === id);
    if (it) { it.classList.add('on'); const d = it.closest('details'); if (d) d.open = true; it.scrollIntoView({ block: 'nearest' }); return; }
  }
}
$('navq').addEventListener('input', e => { buildNav(e.target.value); markNav(); });

// ----- context menu -----
function showCtx(ev, n) {
  select(n);
  const open = (view, extra = {}) => go({ view, scope: n.id, ...extra });
  const items = [{ head: n.label }, { label: 'Drill into', run: () => drill(n) }, { sep: 1 },
    ...viewsFor(n).map(v => ({ label: v.view === 'trace' ? v.label : 'Open in ' + v.label, run: () => go({ view: v.view, scope: v.scope, sel: v.sel }) })), { sep: 1 },
    { label: 'Path from here\u2026', run: () => startPath(n.id) }, { label: 'Walk from here', run: () => startWalk(n.id) }, { sep: 1 },
    BUILD ? { label: 'Add to story (step ' + (BUILD.story.steps.length + 1) + ')', run: () => addBuilderStep(n) } : { label: 'Start story here', run: () => startBuilder(null, n) }, ...(BUILD && BUILD.story.steps.length ? [{ label: 'Set as path end of step ' + BUILD.story.steps.length, run: () => setPathEnd(n) }] : []), { sep: 1 },
    { label: 'Copy id', run: () => { navigator.clipboard && navigator.clipboard.writeText(n.id); toast('Copied'); } }, { label: 'Copy as markdown', run: () => { navigator.clipboard && navigator.clipboard.writeText('**' + n.label + '** (`' + n.id + '`)' + (n.summary ? '\n' + n.summary : '')); toast('Copied'); } }];
  const a = { getBoundingClientRect: () => ({ left: ev.clientX, bottom: ev.clientY, top: ev.clientY }) }; openMenu(a, items);
}
function hideCtx() { /* menus share one element */ }

// ----- help + keyboard -----
const KEYS = [['/ or Ctrl+K', 'Search everything'], ['F', 'Find (same as /)'], ['0', 'Fit to screen'], ['+ / \u2212', 'Zoom'], ['Alt+\u2190 / Backspace', 'Back'], ['Esc', 'Clear selection / close'],
  ['T', 'Toggle theme'], ['W', 'Walk mode'], ['P', 'Path tool'], ['\u2190 \u2192', 'Step through a story'], ['?', 'This help'], ['Double-click', 'Drill into a card'], ['Right-click', 'Card menu'], ['Scroll', 'Zoom (deep zoom enters, far-out goes up)']];
$('helpList').innerHTML = KEYS.map(k => '<div><kbd>' + esc(k[0]) + '</kbd><span>' + esc(k[1]) + '</span></div>').join('');
addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''));
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (typing) return;
  if (e.key === '/' || e.key === 'f') { e.preventDefault(); openPalette(); }
  else if (e.key === '?') $('help').classList.toggle('on');
  else if (e.key === '0') fit(true, true); else if (e.key === '+' || e.key === '=') zoomAt(1.25); else if (e.key === '-') zoomAt(0.8);
  else if (e.key === 't') toggleTheme();
  else if (e.key === 'w') (walkMode ? stopWalk() : startWalk(S.sel));
  else if (e.key === 'p') startPath(S.sel);
  else if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowLeft')) { e.preventDefault(); back(); }
  else if (e.key === 'Escape') { $('help').classList.remove('on'); closeMenus(); if (story) endStory(); else { S.sel = null; applySel(); closeSide(); pathMode = false; $('pathBtn').classList.remove('on'); } }
  else if (story && e.key === 'ArrowRight') stepStory(1); else if (story && e.key === 'ArrowLeft') stepStory(-1);
});

// ----- inspector -----
function factRow(k, v) { return v == null || v === '' ? '' : '<tr><td>' + esc(k) + '</td><td>' + v + '</td></tr>'; }
// Every inspector section is always shown. When it has no data it says why and how to get some, never a blank gap.
function noData(title, why) { return '<div class="sect">' + title + '</div><div class="nodata">' + why + '</div>'; }
function whyNoHistory() { const st = BP.meta.settings || {}; return st.noHistory ? 'History was skipped (<code>--no-history</code>). Re-scan without it.' : BP.meta.shallow ? 'Shallow clone: re-scan with <code>--deepen</code> to fetch history.' : 'No commits in the scan window touched this. Re-scan with a longer <code>--since</code>.'; }
let SIDE_TAB = 'Overview';
const TAB_OF = { 'USED BY': 'Relations', 'DEPENDS ON': 'Relations', RELATIONS: 'Relations', TESTS: 'Quality', SECURITY: 'Quality', HISTORY: 'History' };
// Splits the inspector into tabs after the button row: Overview, Relations, Quality (tests + security), History.
function tabify(side) {
  const row = side.querySelector('.btnrow'); if (!row) return;
  const tabs = { Overview: [], Relations: [], Quality: [], History: [] }; let cur = 'Overview';
  [...side.children].slice([...side.children].indexOf(row) + 1).forEach(el => { if (el.classList.contains('sect')) cur = TAB_OF[el.textContent.replace(/ \u00b7.*| \(.*/, '').trim()] || (cur === 'Overview' ? 'Overview' : 'Overview'); tabs[cur].push(el); });
  const names = Object.keys(tabs).filter(k => tabs[k].length); if (names.length < 2) return;
  const real = k => tabs[k].some(e => !e.classList.contains('sect') && !e.classList.contains('nodata'));
  if (!names.includes(SIDE_TAB)) SIDE_TAB = 'Overview';
  const bar = document.createElement('div'); bar.className = 'tabs'; bar.setAttribute('role', 'tablist');
  const show = k => { SIDE_TAB = k; names.forEach(m => tabs[m].forEach(e => { e.style.display = m === k ? '' : 'none'; })); bar.querySelectorAll('button').forEach(b => { b.classList.toggle('on', b.dataset.t === k); b.setAttribute('aria-selected', b.dataset.t === k); }); };
  names.forEach(k => { const b = document.createElement('button'); b.dataset.t = k; b.setAttribute('role', 'tab'); b.textContent = k; if (!real(k)) b.classList.add('quiet'); b.title = real(k) ? k : k + ': no data'; b.onclick = () => show(k); bar.appendChild(b); });
  row.after(bar); show(SIDE_TAB);
}
function openSide(n) {
  const side = $('side'); side.classList.add('open'); const f = n.facts || {};
  let html = '<div class="shead"><span class="chip" style="background:' + color(n) + '">' + esc((KIND[n.kind] || [0, n.kind])[1]) + '</span><button class="x" id="sx" title="close (Esc)">\u00d7</button></div><h3>' + esc(n.label) + '</h3><div class="sid" id="sid" title="click to copy">' + esc(n.id) + '</div>';
  if (n.summary) html += '<div class="sum">' + esc(n.summary) + '</div>';
  html += '<div class="btnrow"><button data-a="drill">Open in diagram</button><button data-a="walk">Walk</button><button data-a="path">Path\u2026</button><button data-a="story">+ Story</button></div>';
  const nat = naturalView(n).view, vs = viewsFor(n).filter(v => v.view !== nat);
  if (vs.length) html += '<div class="opensect"><small>OPEN IN</small>' + vs.map((v, i) => '<button class="vchip" data-v="' + i + '">' + esc(v.label) + '</button>').join('') + '</div>';
  if (n.kind === 'repo') html += stackPanel(n);
  const rows = [factRow('Lines', f.lines), factRow('Symbols', f.symbols), factRow('Used by / depends on', f.fanIn != null ? f.fanIn + ' / ' + f.fanOut : ''), factRow('Complexity', f.complexity),
    factRow('Commits', f.commits ? f.commits + ' \u00b7 last ' + ago(f.lastTouched) : ''), factRow('AI-assisted', f.commits ? f.aiShare + '%' : ''), factRow('Hotspot score', f.hotspot || ''),
    factRow('Tests', f.testStatus && f.testStatus !== 'test' ? { direct: '\u2713 tested' + (f.inlineTests ? ' (inline)' : ''), indirect: '! indirect only', untested: '\u2717 untested' }[f.testStatus] : ''),
    factRow('Measured coverage', f.coverage ? f.coverage.pct + '% (' + f.coverage.covered + '/' + f.coverage.total + ' lines)' : ''), factRow('Schema', n.schema), factRow('Command', n.command ? '<code>' + esc(n.command) + '</code>' : ''), factRow('Folder', n.folder),
    factRow('Layer', n.layer), factRow('Community', n.community != null && BP.communities && BP.communities[n.community] ? esc(BP.communities[n.community].name) + ' <small>(' + BP.communities[n.community].size + ' files)</small>' : ''), factRow('Core abstraction', (BP.godNodes || []).some(g => g.id === n.id) ? 'yes: among the most connected files' : ''), factRow('Author', n.author), factRow('Date', n.date), factRow('Subject', n.subject)].join('');
  html += rows ? '<div class="sect">FACTS</div><table class="facts">' + rows + '</table>' : !['file', 'comp', 'repo', 'sym'].includes(n.kind) ? '' : noData('FACTS', 'No measured facts for this ' + esc((KIND[n.kind] || [0, n.kind])[1].toLowerCase()) + '. Facts come from source files, git history and test analysis.');
  if (n.kind === 'file' && !(f.testsDirect && f.testsDirect.length) && f.testStatus !== 'test') html += noData('TESTS', f.testStatus === 'indirect' ? 'No test targets this file directly; it is only reached indirectly through other code.' : 'No test found for this file (by naming, declared subject or calls from tests).');
  if (f.testsDirect && f.testsDirect.length) html += '<div class="sect">TESTS</div><ul>' + f.testsDirect.map(t => '<li data-goto="' + esc(t) + '">' + esc(short(relPath(byId(t) || { id: t }), 40)) + '</li>').join('') + '</ul>';
  const sec = ((BP.meta.security && BP.meta.security.top) || []).filter(t => n.kind === 'file' && n.id.endsWith('/' + t.file));
  if (n.kind === 'file' && !sec.length) html += noData('SECURITY', BP.meta.security ? 'No security findings in this file.' : 'Security was not scanned. Run <code>CB security</code> or re-scan.');
  if (sec.length) html += '<div class="sect">SECURITY</div><ul>' + sec.map(t => '<li><span class="tag ' + (t.severity === 'high' ? 'red' : 'amber') + '">' + t.severity + '</span> ' + esc(t.what) + ' \u00b7 line ' + (t.line || '\u2013') + '</li>').join('') + '</ul>';
  if (n.columns && n.columns.length) html += '<div class="sect">COLUMNS</div><table class="facts">' + n.columns.map(c => '<tr><td>' + (c.pk ? '<b class="pk">PK</b> ' : '') + (c.fk ? '<b class="fk">FK</b> ' : '') + esc(c.name) + '</td><td>' + esc(c.type || '') + (c.fk ? ' \u2192 ' + esc(c.fk) : '') + '</td></tr>').join('') + '</table>';
  if (n.grants && n.grants.length) html += '<div class="sect">GRANTS</div><ul>' + n.grants.map(g => '<li>' + esc(g.priv) + ' \u2192 ' + esc(g.to) + '</li>').join('') + '</ul>';
  const kids = BP.nodes.filter(x => x.comp === n.id || x.file === n.id); if (kids.length && kids.length < 400) html += '<div class="sect">CONTAINS (' + kids.length + ')</div><ul>' + kids.slice(0, 30).map(k => '<li data-goto="' + esc(k.id) + '">' + esc(k.label) + '</li>').join('') + (kids.length > 30 ? '<li class="more">+' + (kids.length - 30) + ' more</li>' : '') + '</ul>';
  html += relationsHtml('USED BY', inE(n.id), e => e.from) + relationsHtml('DEPENDS ON', outE(n.id), e => e.to);
  if (!relatedCount(n.id)) html += noData('RELATIONS', 'Nothing links to or from this ' + esc((KIND[n.kind] || [0, n.kind])[1].toLowerCase()) + ' in the scan. For flows the scan cannot see (DI, async, config), add a link in <code>overlay.json</code>.');
  const hist = BP.nodes.filter(s => s.kind === 'session' && inE(n.id).some(e => e.from === s.id && e.kind === 'touched')).sort((a, b) => String(b.date).localeCompare(a.date)).slice(0, 6);
  if (!hist.length && ['file', 'comp', 'repo'].includes(n.kind)) html += noData('HISTORY', whyNoHistory());
  if (hist.length) html += '<div class="sect">HISTORY</div>' + hist.map(s => '<div class="hist" data-goto="' + esc(s.id) + '">' + (s.ai ? '\u{1F916} ' : '') + esc(s.date) + ' \u00b7 ' + esc(short(s.subject || '', 44)) + '</div>').join('');
  side.innerHTML = html; tabify(side);
  $('sx').onclick = () => { S.sel = null; applySel(); closeSide(); };
  $('sid').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(n.id); toast('Id copied'); };
  side.querySelectorAll('[data-goto]').forEach(a => a.onclick = () => navigateTo(a.dataset.goto));
  side.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { const v = vs[+b.dataset.v]; go({ view: v.view, scope: v.scope, sel: v.sel }); });
  side.querySelectorAll('[data-a]').forEach(b => b.onclick = () => ({ drill: () => drill(n), walk: () => startWalk(n.id), path: () => startPath(n.id), story: () => (BUILD ? addBuilderStep(n) : startBuilder(null, n)) })[b.dataset.a]());
}
function relatedCount(id) { const skip = ['inside', 'in', 'touched']; return [...inE(id), ...outE(id)].filter(e => !skip.includes(e.kind)).length; }
function relationsHtml(title, edges, pick) {
  const by = {}; edges.filter(e => byId(pick(e)) && !['inside', 'in', 'touched'].includes(e.kind)).forEach(e => (by[e.kind] = by[e.kind] || []).push(e));
  const keys = Object.keys(by); if (!keys.length) return '';
  return '<div class="sect">' + title + '</div>' + keys.map(k => '<div class="relkind">' + esc(k) + ' (' + by[k].length + ')</div><ul>' + by[k].slice(0, 12).map(e => '<li data-goto="' + esc(pick(e)) + '">' + esc(short(byId(pick(e)).label, 38)) + (e.inferred ? ' <small>inferred</small>' : '') + '</li>').join('') + (by[k].length > 12 ? '<li class="more">+' + (by[k].length - 12) + ' more</li>' : '') + '</ul>').join('');
}
function stackPanel(n) {
  const s = (BP.stack || {})[n.label]; if (!s) return '';
  const bar = s.languages.slice(0, 6).map(l => '<i style="flex:' + Math.max(l.pct, 1) + ';background:' + LANG_COLORS[(s.languages.indexOf(l)) % LANG_COLORS.length] + '" title="' + esc(l.lang + ' ' + l.pct + '%') + '"></i>').join('');
  let h2 = '<div class="sect">STACK \u00b7 ' + esc(s.shape) + '</div><div class="langbar">' + bar + '</div><div class="chips">' + s.languages.slice(0, 6).map(l => '<span>' + esc(l.lang) + ' ' + l.pct + '%' + (l.depth !== 'deep' ? ' <em>' + l.depth + '</em>' : '') + '</span>').join('') + '</div>';
  const chips = [...s.frameworks.map(f => f.name), ...s.databases, ...s.schedulers.map(x => x.name), ...s.testFrameworks, ...s.ci, ...s.infra];
  if (chips.length) h2 += '<div class="chips alt">' + chips.map(c => '<span>' + esc(c) + '</span>').join('') + '</div>';
  const used = BP.meta.settings || {}, rec = s.recommend.filter(r => r.flag !== '(no flag)' && !(/^--engram/.test(r.flag) && used.engram) && !(/^--controlm/.test(r.flag) && (used.controlm || []).length)); if (rec.length) h2 += '<div class="sect">RECOMMENDED FLAGS</div><ul class="flags">' + rec.map(r => '<li><code>' + esc(r.flag) + '</code><br><small>' + esc(r.why) + '</small></li>').join('') + '</ul>';
  if (s.notes.length) h2 += '<ul class="flags">' + s.notes.map(x => '<li><small>\u26a0 ' + esc(x) + '</small></li>').join('') + '</ul>';
  if (BP.meta.security) h2 += '<div class="sect">SECURITY</div><div class="chips"><span>grade ' + BP.meta.security.grade + ' \u00b7 ' + BP.meta.security.score + '/100</span><span>' + BP.meta.security.high + ' high</span><span>' + BP.meta.security.medium + ' medium</span></div>';
  return h2;
}
const LANG_COLORS = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff', '#f7768e'];
