// ===== render: SVG drawing, pan/zoom, level of detail, highlight, minimap =====
const NS = 'http://www.w3.org/2000/svg';
const svg = document.getElementById('canvas');
const T = { k: 1, x: 0, y: 0 };
let M = null, VP = null, EL = new Map(), EDGES = [], ADJ = new Map(), POS = new Map(), fitK = 1, hoverId = null, cooldown = 0;

function h(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}
// Arrowheads keep a constant on-screen size: the marker's viewBox is fixed and its box is resized on every zoom.
const ARROW_PX = 20;
function sizeMarkers() { const s = ARROW_PX / (T.k || 1); svg.querySelectorAll('marker').forEach(m => { m.setAttribute('markerWidth', s); m.setAttribute('markerHeight', s); }); }
const marker = (defs, kind) => {
  const id = 'ah-' + kind; if (defs.querySelector('#' + id)) return id;
  const m = h('marker', { id, viewBox: '0 0 26 26', markerWidth: ARROW_PX / (T.k || 1), markerHeight: ARROW_PX / (T.k || 1), refX: 24, refY: 13, orient: 'auto-start-reverse', markerUnits: 'userSpaceOnUse' }, defs);
  h('path', { d: 'M0,1 L25.5,13 L0,25 L6.5,13 z', fill: EDGE[kind] || '#a3aab6', stroke: 'none' }, m); return id; // swept arrowhead
};

// ----- overlays: an extra ring/bar on cards -----
let SECURITY_FILES = null;
const COMM_COLORS = ['#7aa2f7', '#9ece6a', '#e0af68', '#bb9af7', '#7dcfff', '#f7768e', '#ff9e64', '#73daca', '#c0caf5', '#b4f9f8'];
function overlayInfo(n) {
  const f = n.facts || {}, o = S.overlay;
  if (S.view === 'changes' && o === 'none' && f.aiShare >= 50 && f.commits) return { c: '#bb9af7', w: 2.6 }; // Changes view: AI-heavy files stand out by default
  if (o === 'recent' && f.lastTouched && (Date.now() - new Date(f.lastTouched)) < 14 * 864e5) return { c: '#e0af68', w: 2.6 };
  if (o === 'ai' && f.aiShare >= 50 && f.commits) return { c: '#bb9af7', w: 2.6 };
  if (o === 'security') {
    SECURITY_FILES = SECURITY_FILES || new Set(((BP.meta.security && BP.meta.security.top) || []).flatMap(t => Object.keys(BP.meta.repoDirs || {}).map(r => 'file:' + r + '/' + t.file)));
    if (SECURITY_FILES.has(n.id)) return { c: '#f7768e', w: 2.8 };
  }
  if (o === 'community' && n.community != null) return { c: COMM_COLORS[n.community % COMM_COLORS.length], w: 3 };
  if (o === 'hotspot' && f.hotspot > 0) return { c: '#ff9e64', w: 1.2 + Math.min(4, f.hotspot * 4) };
  if (o === 'coverage' && f.testStatus && f.testStatus !== 'test') return { c: { direct: '#9ece6a', indirect: '#e0af68', untested: '#f7768e' }[f.testStatus], w: 2.4 };
  return null;
}

function cardGroup(it, parent) {
  const n = it.n, c = color(n), g = h('g', { class: 'node' + (it.ghost ? ' ghost' : ''), 'data-id': n.id, tabindex: 0, role: 'button', 'aria-label': (KIND[n.kind] || ['', n.kind])[1] + ' ' + n.label }, parent);
  const ov = overlayInfo(n);
  h('rect', { class: 'cardbg', x: it.x, y: it.y, width: it.w, height: it.h, rx: 8 }, g); // opaque base: links never show through the text
  h('rect', { class: 'card', x: it.x, y: it.y, width: it.w, height: it.h, rx: 8, fill: c + '1c', stroke: ov ? ov.c : c, 'stroke-width': ov ? ov.w : 1.2 }, g);
  h('rect', { x: it.x, y: it.y, width: 4, height: it.h, rx: 2, fill: c }, g);
  if (S.overlay === 'coverage' && n.facts && n.facts.testStatus && n.facts.testStatus !== 'test') h('rect', { x: it.x + 4, y: it.y, width: it.w - 4, height: 3, fill: ov.c }, g);
  const lbl = h('text', { class: 'label', x: it.x + 12, y: it.y + (it.small ? 18 : 21), 'font-size': it.small ? 11 : 12.5, 'font-weight': 600 }, g, short(n.label, it.small ? 20 : 28));
  h('title', {}, lbl, n.id);
  if (it.small) {
    const f = n.facts || {};
    if (f.coverage) h('text', { class: 'detail', x: it.x + 12, y: it.y + 34, 'font-size': 9.5, fill: '#9a9fa8' }, g, f.coverage.pct + '% covered');
    else if (n.kind === 'session') h('text', { class: 'detail', x: it.x + 12, y: it.y + 34, 'font-size': 9.5, fill: '#9a9fa8' }, g, (n.ai ? '\u{1F916} ' : '') + (n.date || ''));
    else if (f.testStatus) h('text', { class: 'detail', x: it.x + 12, y: it.y + 34, 'font-size': 9.5, fill: '#9a9fa8' }, g, { direct: '\u2713 tested', indirect: '! indirect', untested: '\u2717 untested', test: 'test file' }[f.testStatus]);
    if (f.testStatus === 'untested') h('rect', { x: it.x, y: it.y, width: it.w, height: it.h, rx: 8, fill: '#f7768e18' }, g);
    if (f.testStatus === 'direct') h('rect', { x: it.x, y: it.y, width: it.w, height: it.h, rx: 8, fill: '#9ece6a14' }, g);
    return g;
  }
  const sub = n.kind === 'state' ? (n.initial ? '\u25B6 initial state' : n.terminal ? '\u25A0 terminal state' : 'state') : n.kind === 'fsm' ? 'state machine' : n.kind === 'file' ? relPath(n) : n.kind === 'comp' ? (n.layer || '') : n.kind === 'route' ? 'entry point' : n.kind === 'table' ? (n.schema || 'table') : n.kind === 'session' ? (n.date + ' \u00b7 ' + (n.author || '')) : n.kind === 'job' ? (n.folder || '') : (KIND[n.kind] || [0, n.kind])[1];
  h('text', { class: 'label sub', x: it.x + 12, y: it.y + 37, 'font-size': 10, fill: '#9a9fa8' }, g, short(sub, 38));
  const f = n.facts || {}, bits = [];
  if (n.kind === 'comp') { const nf = BP.nodes.filter(x => x.comp === n.id).length; bits.push(nf + ' files'); }
  if (f.symbols) bits.push(f.symbols + ' sym'); if (f.fanIn || f.fanOut) bits.push('\u2190' + (f.fanIn || 0) + ' \u2192' + (f.fanOut || 0));
  if (f.commits) bits.push(f.commits + ' commits \u00b7 ' + ago(f.lastTouched));
  if (n.kind === 'job' && n.command) bits.push(short(n.command, 30));
  if (n.summary) h('text', { class: 'detail', x: it.x + 12, y: it.y + 51, 'font-size': 9.5, fill: color(n) }, g, short(n.summary, 36));
  else if (bits.length) h('text', { class: 'detail', x: it.x + 12, y: it.y + 51, 'font-size': 9.5, fill: color(n) }, g, short(bits.join(' \u00b7 '), 38));
  if (f.testStatus && f.testStatus !== 'test') {
    const b = { direct: ['\u2713', '#9ece6a'], indirect: ['!', '#e0af68'], untested: ['\u2717', '#f7768e'] }[f.testStatus];
    h('circle', { class: 'detail', cx: it.x + it.w - 14, cy: it.y + 14, r: 8, fill: b[1] + '33', stroke: b[1], 'stroke-width': 1 }, g);
    h('text', { class: 'detail', x: it.x + it.w - 14, y: it.y + 18, 'font-size': 10, 'text-anchor': 'middle', fill: b[1] }, g, b[0]);
  }
  if ((S.view === 'changes' ? f.aiShare > 0 : f.aiShare >= 50) && f.commits) h('text', { class: 'detail', x: it.x + it.w - 8, y: it.y + it.h - 8, 'font-size': 9, 'text-anchor': 'end', fill: '#bb9af7' }, g, '\u{1F916} ' + f.aiShare + '%');
  if (n.kind === 'session' && n.ai) h('text', { class: 'detail', x: it.x + it.w - 8, y: it.y + 16, 'font-size': 11, 'text-anchor': 'end' }, g, '\u{1F916}');
  return g;
}

function erdGroup(it, parent) {
  const n = it.n, c = color(n), g = h('g', { class: 'node', 'data-id': n.id, tabindex: 0 }, parent);
  h('rect', { class: 'card', x: it.x, y: it.y, width: it.w, height: it.h, rx: 8, fill: '#25272b', stroke: c, 'stroke-width': 1.3 }, g);
  h('rect', { x: it.x, y: it.y, width: it.w, height: 26, rx: 8, fill: c + '33' }, g);
  h('text', { class: 'label', x: it.x + 10, y: it.y + 17, 'font-size': 12, 'font-weight': 700 }, g, short(n.label, 24) + (n.isView ? ' (view)' : ''));
  (n.columns || []).slice(0, 12).forEach((col, i) => {
    const y = it.y + 42 + i * 15;
    if (col.pk) h('text', { class: 'detail', x: it.x + 8, y, 'font-size': 9, fill: '#e0af68', 'font-weight': 700 }, g, 'PK');
    if (col.fk) h('text', { class: 'detail', x: it.x + 8, y, 'font-size': 9, fill: '#ff9e64', 'font-weight': 700 }, g, 'FK');
    h('text', { class: 'detail', x: it.x + 26, y, 'font-size': 10.5 }, g, short(col.name, 18));
    h('text', { class: 'detail', x: it.x + it.w - 8, y, 'font-size': 9.5, 'text-anchor': 'end', fill: '#9a9fa8' }, g, short(col.type || '', 14));
  });
  if ((n.columns || []).length > 12) h('text', { class: 'detail', x: it.x + 10, y: it.y + it.h - 6, 'font-size': 9, fill: '#9a9fa8' }, g, '+' + (n.columns.length - 12) + ' more');
  return g;
}

// Each link leaves and enters a card at its own height ("port"), so many links
// no longer pile up on one point of the card edge. py/pb are 0..1 positions.
function edgePath(a, b, pa, pb) {
  const ya = a.y + a.h * (pa == null ? .5 : pa), yb = b.y + b.h * (pb == null ? .5 : pb);
  const sameCol = Math.abs(a.x - b.x) < 8;
  if (sameCol) { const x = a.x + a.w, bulge = 34 + Math.min(80, Math.abs(ya - yb) / 6); return `M${x},${ya} C${x + bulge},${ya} ${x + bulge},${yb} ${x},${yb}`; }
  const fwd = b.x > a.x; const x1 = fwd ? a.x + a.w : a.x, x2 = fwd ? b.x : b.x + b.w, mx = (x1 + x2) / 2;
  return `M${x1},${ya} C${mx},${ya} ${mx},${yb} ${x2},${yb}`;
}
// A pair A->B and B->A is drawn once, with an arrowhead at both ends.
function mergeReciprocal(edges) {
  const first = new Map(), merged = new Set(), drawn = [], twins = new Map();
  for (const e of edges) {
    const mate = first.get(e.to + '\u0001' + e.from);
    if (mate && !mate.label && !e.label && !merged.has(mate)) { merged.add(mate); twins.set(mate, e); continue; }
    first.set(e.from + '\u0001' + e.to, e); drawn.push(e);
  }
  return { drawn, twins };
}
// Midpoint of a link, for its label.
function edgeMid(a, b, pa, pb) {
  const ya = a.y + a.h * (pa == null ? .5 : pa), yb = b.y + b.h * (pb == null ? .5 : pb);
  if (Math.abs(a.x - b.x) < 8) return { x: a.x + a.w + (34 + Math.min(80, Math.abs(ya - yb) / 6)) * .75, y: (ya + yb) / 2 };
  const fwd = b.x > a.x; return { x: ((fwd ? a.x + a.w : a.x) + (fwd ? b.x : b.x + b.w)) / 2, y: (ya + yb) / 2 };
}
function assignPorts(edges) {
  const slots = new Map(), side = (id, s) => id + '|' + s;
  const reg = (id, s, e, end, otherY) => { const k = side(id, s); (slots.get(k) || slots.set(k, []).get(k)).push({ e, end, otherY }); };
  for (const e of edges) {
    const a = POS.get(e.from), b = POS.get(e.to); if (!a || !b) continue;
    const same = Math.abs(a.x - b.x) < 8, fwd = b.x > a.x;
    reg(e.from, same || fwd ? 'r' : 'l', e, 'a', b.y); reg(e.to, same ? 'r' : fwd ? 'l' : 'r', e, 'b', a.y);
  }
  slots.forEach(list => {
    list.sort((p, q) => p.otherY - q.otherY);
    list.forEach((s, i) => { (s.e._p = s.e._p || {})[s.end] = list.length === 1 ? .5 : .18 + .64 * i / (list.length - 1); });
  });
}

function draw() {
  svg.innerHTML = ''; EL = new Map(); EDGES = []; ADJ = new Map(); POS = new Map(); VP = null;
  document.body.classList.remove('empty');
  const tbl = document.getElementById('tbl'); tbl.style.display = 'none'; svg.style.visibility = 'visible';
  if (M && M.kind === 'table') { svg.style.visibility = 'hidden'; document.getElementById('empty').style.display = 'none'; document.body.classList.add('empty'); drawTable(tbl); setStatus(); return; }
  const empty = document.getElementById('empty');
  if (!M || M.empty || !M.layout) { empty.style.display = 'block'; document.body.classList.add('empty'); const msg = (M && M.empty) || 'No data for this view.', flag = (msg.match(/--[a-z]+(?: <[^>]+>)?/) || [])[0];
    empty.innerHTML = '<div class="eicon">\u2205</div><h3>' + esc((M && M.title) || S.view + ' view: nothing to show') + '</h3><p>' + esc(msg) + '</p>' + (flag ? '<p class="ehint">To fill it: <code>CB scan ... ' + esc(flag) + '</code></p>' : '') + '<p><button class="ebtn" onclick="go({ view: \'architecture\', scope: null })">Back to architecture</button></p>'; setStatus(); drawMini(); return; }
  empty.style.display = 'none';
  const defs = h('defs', {}, svg); VP = h('g', { id: 'vp' }, svg);
  const L = M.layout;
  for (const b of L.bands) { h('rect', { class: 'band', x: b.x, y: b.y, width: b.w, height: b.h, rx: 12 }, VP); if (b.label) h('text', { class: 'bandlabel', x: b.x + 14, y: b.y + 30, 'font-size': 11 }, VP, b.label); }
  L.items.forEach(i => POS.set(i.n.id, i));
  if (M.kind === 'sequence') drawSequence(VP); else if (M.kind === 'waterfall') drawWaterfall(VP);
  else {
    const eg = h('g', { class: 'edges' }, VP);
    const maxC = Math.max(1, ...M.edges.map(e => e.count || 1));
    const { drawn, twins } = mergeReciprocal(M.edges);
    assignPorts(drawn);
    for (const e of drawn) {
      const a = POS.get(e.from), b = POS.get(e.to); if (!a || !b) continue;
      const w = 1 + 2 * Math.sqrt((e.count || 1) / maxC), col = EDGE[e.kind] || '#a3aab6';
      const p = h('path', { class: 'link', style: 'color:' + col, d: edgePath(a, b, e._p && e._p.a, e._p && e._p.b), stroke: col, 'stroke-width': w.toFixed(1), fill: 'none', 'marker-end': 'url(#' + marker(defs, e.kind in EDGE ? e.kind : 'uses') + ')' }, eg);
      h('title', {}, p, e.kind + (e.count > 1 ? ' \u00d7' + e.count : '') + (e.inferred ? ' (inferred)' : '') + '\n' + e.from + ' \u2192 ' + e.to);
      if (e.inferred) p.setAttribute('stroke-dasharray', '5 3');
      const back = twins.get(e);
      if (back) { p.setAttribute('marker-start', 'url(#' + marker(defs, back.kind in EDGE ? back.kind : 'uses') + ')'); p.firstChild.textContent += '\n' + back.from + ' \u2192 ' + back.to + ' (' + back.kind + ')'; EDGES.push({ e: back, el: p }); }
      if (e.label && M.kind !== 'sequence') { const mid = edgeMid(a, b, e._p && e._p.a, e._p && e._p.b); h('text', { class: 'elabel', x: mid.x, y: mid.y - 4, 'text-anchor': 'middle', 'font-size': 10.5 }, eg, short(e.label, 24) + (e.count > 1 ? ' \u00d7' + e.count : '')); }
      EDGES.push({ e, el: p });
      (ADJ.get(e.from) || ADJ.set(e.from, new Set()).get(e.from)).add(e.to); (ADJ.get(e.to) || ADJ.set(e.to, new Set()).get(e.to)).add(e.from);
    }
    const ng = h('g', { class: 'nodes' }, VP);
    for (const it of L.items) { const g = M.kind === 'erd' ? erdGroup(it, ng) : cardGroup(it, ng); EL.set(it.n.id, g); wire(g, it.n); }
  }
  applyT(); applySel(); setStatus(); drawMini();
}

function wire(g, n) {
  g.addEventListener('click', ev => { ev.stopPropagation(); onCard(n); });
  g.addEventListener('dblclick', ev => { ev.stopPropagation(); drill(n); });
  g.addEventListener('contextmenu', ev => { ev.preventDefault(); showCtx(ev, n); });
  g.addEventListener('mouseenter', () => { hoverId = n.id; highlight(n.id); });
  g.addEventListener('mouseleave', () => { hoverId = null; applySel(); });
  g.addEventListener('keydown', ev => { if (ev.key === 'Enter') onCard(n); });
}

function highlight(id, set) {
  const nb = set || new Set([id, ...(ADJ.get(id) || [])]);
  EL.forEach((g, k) => g.classList.toggle('dim', !nb.has(k)));
  EDGES.forEach(x => { const on = set ? set.has(x.e.from) && set.has(x.e.to) : x.e.from === id || x.e.to === id; x.el.classList.toggle('hi', on); x.el.classList.toggle('dim', !on); });
}
function applySel() {
  markNav();
  EL.forEach(g => g.classList.remove('sel'));
  if (S.sel && EL.has(S.sel)) { EL.get(S.sel).classList.add('sel'); highlight(S.sel); }
  else { EL.forEach(g => g.classList.remove('dim')); EDGES.forEach(x => { x.el.classList.remove('hi', 'dim'); }); }
}

// ----- sequence & waterfall -----
function drawSequence(parent) {
  const order = M.order, CW = 200, x0 = 40, idx = new Map(order.map((n, i) => [n.id, i]));
  const defs = svg.querySelector('defs');
  order.forEach((n, i) => {
    const x = x0 + i * CW, c = color(n), g = h('g', { class: 'node', 'data-id': n.id, tabindex: 0 }, parent);
    h('rect', { class: 'card', x, y: 16, width: 170, height: 40, rx: 8, fill: c + '22', stroke: c, 'stroke-width': 1.3 }, g);
    h('text', { class: 'label', x: x + 10, y: 40, 'font-size': 12, 'font-weight': 600 }, g, short(n.label, 22));
    h('line', { x1: x + 85, y1: 56, x2: x + 85, y2: M.layout.height - 20, stroke: '#4a4e56', 'stroke-dasharray': '4 4' }, parent);
    EL.set(n.id, g); wire(g, n); POS.set(n.id, { x, y: 16, w: 170, h: 40 });
  });
  M.arrows.forEach((a, i) => {
    const y = 90 + i * 38, x1 = x0 + idx.get(a.from) * CW + 85, x2 = x0 + idx.get(a.to) * CW + 85, col = EDGE[a.kind] || '#e0af68';
    const mk = marker(defs, a.kind in EDGE ? a.kind : 'uses');
    if (x1 === x2) { h('path', { class: 'link', d: `M${x1},${y} h34 v14 h-34`, stroke: col, fill: 'none', 'stroke-width': 1.6, 'marker-end': 'url(#' + mk + ')' }, parent); }
    else h('line', { class: 'link', x1, y1: y, x2, y2: y, stroke: col, 'stroke-width': 1.6, 'marker-end': 'url(#' + mk + ')', 'stroke-dasharray': a.inferred ? '5 3' : '' }, parent);
    h('text', { class: 'seqlabel', x: (x1 + x2) / 2 + (x1 === x2 ? 40 : 0), y: y - 6, 'font-size': 10, 'text-anchor': 'middle' }, parent, a.kind + (a.inferred ? ' (inferred)' : ''));
  });
}
function drawWaterfall(parent) {
  const rows = M.rows, max = Math.max(...rows.map(r => (r.n.loc || (r.n.facts && r.n.facts.lines) || 40)), 40);
  let t = 0;
  rows.forEach((r, i) => {
    const y = 20 + i * 34, c = color(r.n), len = Math.max(30, 380 * ((r.n.loc || (r.n.facts && r.n.facts.lines) || 40) / max));
    const g = h('g', { class: 'node', 'data-id': r.n.id, tabindex: 0 }, parent);
    h('text', { class: 'label', x: 16 + r.depth * 18, y: y + 17, 'font-size': 12 }, g, short(r.n.label, 30));
    h('rect', { class: 'card', x: 330 + t, y: y + 4, width: len, height: 18, rx: 4, fill: c + '55', stroke: c }, g);
    h('text', { class: 'detail', x: 336 + t, y: y + 17, 'font-size': 9.5 }, g, (r.n.loc || (r.n.facts && r.n.facts.lines) || '') + ' loc');
    t += 18; EL.set(r.n.id, g); wire(g, r.n); POS.set(r.n.id, { x: 330 + t, y, w: len, h: 22 });
  });
}

// ----- pan / zoom / fit -----
function applyT() {
  if (!VP) return;
  VP.setAttribute('transform', `translate(${T.x},${T.y}) scale(${T.k})`); sizeMarkers();
  svg.classList.toggle('lod0', T.k < 0.28); svg.classList.toggle('lod1', T.k >= 0.28 && T.k < 0.62);
  document.getElementById('zoomPct').textContent = Math.round(T.k * 100) + '%';
  drawMini();
}
// fit(animate, all): by default a big diagram opens at a readable zoom (>= READABLE) on its start or the selection;
// the Fit button / key 0 (all = true) shows everything.
const READABLE = 0.55;
function contentBox(L) {
  if (!L.items.length) return { x: 0, y: 0, w: L.width, h: L.height };
  const x0 = Math.min(...L.items.map(i => i.x)) - 20, y0 = Math.min(...L.items.map(i => i.y)) - 30, x1 = Math.max(...L.items.map(i => i.x + i.w)) + 20, y1 = Math.max(...L.items.map(i => i.y + i.h)) + 20;
  return { x: Math.max(0, x0), y: Math.max(0, y0), w: x1 - Math.max(0, x0), h: y1 - Math.max(0, y0) };
}
function fit(animate = true, all = false) {
  if (!M || !M.layout || !VP) return;
  const full = svg.getBoundingClientRect(), side = document.getElementById('side'), r = { width: full.width - (side.classList.contains('open') ? side.offsetWidth : 0), height: full.height }, bb = contentBox(M.layout), t = fitTransform(bb.w, bb.h, r.width, r.height);
  t.x -= bb.x * t.k; t.y -= bb.y * t.k; // layouts can leave empty margins; fit to the cards, not the canvas
  fitK = t.k; Object.assign(T, t);
  if (!all && t.k < READABLE * 0.85 && modelSize(M) > 25) {
    const p = S.sel && POS.get(S.sel), cx = p ? p.x + p.w / 2 : bb.x + Math.min(bb.w, r.width / READABLE) / 2, cy = p ? p.y + p.h / 2 : bb.y + Math.min(bb.h, r.height / READABLE) / 2;
    T.k = READABLE; T.x = r.width / 2 - cx * READABLE; T.y = r.height / 2 - cy * READABLE; if (!p) { T.x = 40 - bb.x * READABLE; T.y = 40 - bb.y * READABLE; }
    if (!fit.told) { fit.told = true; toast('Zoomed to a readable size. Press 0 or Fit to see everything.'); }
  }
  if (animate) { VP.style.transition = 'transform .28s ease'; setTimeout(() => VP && (VP.style.transition = ''), 320); }
  applyT();
}
function zoomAt(f, cx, cy) {
  const r = svg.getBoundingClientRect(); cx = cx == null ? r.width / 2 : cx; cy = cy == null ? r.height / 2 : cy;
  const k = Math.min(6, Math.max(0.03, T.k * f));
  T.x = cx - (cx - T.x) * (k / T.k); T.y = cy - (cy - T.y) * (k / T.k); T.k = k; applyT();
}
function centerOn(id, k) {
  const p = POS.get(id); if (!p) return;
  const sd = document.getElementById('side'), r = { width: svg.getBoundingClientRect().width - (sd.classList.contains('open') ? sd.offsetWidth : 0), height: svg.getBoundingClientRect().height }; T.k = k || Math.max(T.k, 0.9);
  T.x = r.width / 2 - (p.x + p.w / 2) * T.k; T.y = r.height / 2 - (p.y + p.h / 2) * T.k;
  if (VP) { VP.style.transition = 'transform .3s ease'; setTimeout(() => VP && (VP.style.transition = ''), 340); } applyT();
}
let dragging = null;
svg.addEventListener('mousedown', e => { if (e.button === 0 && !e.target.closest('.node')) dragging = { x: e.clientX - T.x, y: e.clientY - T.y, moved: false }; });
addEventListener('mousemove', e => { if (dragging) { dragging.moved = true; T.x = e.clientX - dragging.x; T.y = e.clientY - dragging.y; applyT(); svg.classList.add('panning'); } });
addEventListener('mouseup', () => { if (dragging && !dragging.moved) { S.sel = null; applySel(); closeSide(); } dragging = null; svg.classList.remove('panning'); });
svg.addEventListener('wheel', e => {
  e.preventDefault(); const r = svg.getBoundingClientRect();
  zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
  // semantic zoom: zoom deep onto a card to enter it, zoom far out to go up a level
  const now = Date.now(); if (now < cooldown) return;
  if (T.k > Math.max(fitK * 6, 2.4) && hoverId && byId(hoverId) && ['comp', 'repo', 'file', 'route', 'table'].includes(byId(hoverId).kind)) { cooldown = now + 900; drill(byId(hoverId)); }
  else if (T.k < fitK * 0.5 && S.scope && fitK > 0) { const up = parentView(S.view, S.scope); if (up) { cooldown = now + 900; go(up); toast('Zoomed out: back to ' + up.view); } }
}, { passive: false });
new ResizeObserver(() => { if (M && M.layout) drawMini(); }).observe(svg);

// ----- minimap -----
// Minimap geometry: fit the cards' bounding box (not the layout's padded width) into the canvas.
function miniXform(c) {
  const its = M && M.layout ? M.layout.items : []; if (!its.length) return null;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const i of its) { x0 = Math.min(x0, i.x); y0 = Math.min(y0, i.y); x1 = Math.max(x1, i.x + i.w); y1 = Math.max(y1, i.y + i.h); }
  const pad = 8, s = Math.min((c.width - 2 * pad) / (x1 - x0 || 1), (c.height - 2 * pad) / (y1 - y0 || 1));
  return { s, ox: pad - x0 * s + ((c.width - 2 * pad) - (x1 - x0) * s) / 2, oy: pad - y0 * s + ((c.height - 2 * pad) - (y1 - y0) * s) / 2 };
}
function drawMini() {
  const c = document.getElementById('mini'); if (!c) return; const x = c.getContext('2d'), W = c.width, H = c.height;
  x.clearRect(0, 0, W, H);
  const f = miniXform(c); c.style.display = f ? '' : 'none'; if (!f) return;
  M.layout.items.forEach(i => { x.fillStyle = color(i.n) + 'aa'; x.fillRect(i.x * f.s + f.ox, i.y * f.s + f.oy, Math.max(2, i.w * f.s), Math.max(2, i.h * f.s)); });
  const r = svg.getBoundingClientRect(); x.strokeStyle = '#e0af68'; x.lineWidth = 1.5;
  x.strokeRect((-T.x / T.k) * f.s + f.ox, (-T.y / T.k) * f.s + f.oy, r.width / T.k * f.s, r.height / T.k * f.s);
}
document.getElementById('mini').addEventListener('click', e => {
  const c = e.target, f = miniXform(c); if (!f) return; const b = c.getBoundingClientRect(), r = svg.getBoundingClientRect();
  const wx = ((e.clientX - b.left) * (c.width / b.width) - f.ox) / f.s, wy = ((e.clientY - b.top) * (c.height / b.height) - f.oy) / f.s;
  T.x = r.width / 2 - wx * T.k; T.y = r.height / 2 - wy * T.k; applyT();
});
