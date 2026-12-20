// Static SVG diagram renderer for `CB render` (single view -> .svg file).
import { trace } from './graph.mjs';
import { aggregateEdges } from './aggregate.mjs';

const COLORS = {repo:'#bb9af7',comp:'#7aa2f7',file:'#7dcfff',sym:'#9ece6a',route:'#e0af68',table:'#f7768e',topic:'#ff9e64',ext:'#565f89',pkg:'#2ac3de',session:'#b4f9f8',commit:'#565f89',job:'#e0af68',folder:'#ff9e64',sched:'#bb9af7',ds:'#f7768e'};

const esc = s => String(s || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// Pick nodes for a view type (mirrors the viewer's filters).
export function viewNodes(bp, view) {
  const t = view.type, s = view.scope;
  let ns = bp.nodes;
  if (t === 'architecture') ns = ns.filter(n => ['repo','comp','ext','topic','ds'].includes(n.kind));
  else if (t === 'erd') ns = ns.filter(n => n.kind === 'table');
  else if (t === 'timeline' || t === 'changes') ns = ns.filter(n => ['session','commit','file'].includes(n.kind));
  else if (t === 'schedule') ns = ns.filter(n => ['sched', 'folder', 'job'].includes(n.kind));
  else if (t === 'module' || t === 'class' || t === 'tests') ns = ns.filter(n => ['file','sym','route'].includes(n.kind));
  if (s) ns = ns.filter(n => n.id === s || n.comp === s || (n.file && n.file === s));
  return ns.slice(0, 120);
}

const BAND_ORDER = ['ui', 'api', 'domain', 'integration', 'data', 'shared', 'infra', 'other'];

export function renderSvg(bp, view) {
  const ns = viewNodes(bp, view);
  const idset = new Set(ns.map(n => n.id));
  const arch = view.type === 'architecture';
  // Architecture: columns are layers in a fixed, readable order; others group by kind.
  const cols = {};
  ns.forEach(n => { const k = arch ? (n.layer || (n.kind === 'ext' || n.kind === 'topic' ? 'external' : 'other')) : (n.kind || 'other'); (cols[k] = cols[k] || []).push(n); });
  const keys = Object.keys(cols).sort((a, b) => (BAND_ORDER.indexOf(a) + 99 * (BAND_ORDER.indexOf(a) < 0)) - (BAND_ORDER.indexOf(b) + 99 * (BAND_ORDER.indexOf(b) < 0)));
  const CW = 250, RH = 40, PAD = 40, TOP = 64;
  const W = Math.max(640, PAD * 2 + keys.length * CW);
  const H = Math.max(360, TOP + PAD + Math.max(...keys.map(k => cols[k].length), 1) * RH);
  const pos = {};
  keys.forEach((k, i) => cols[k].forEach((n, j) => { pos[n.id] = { x: PAD + i * CW, y: TOP + j * RH }; }));
  // Architecture: connectors are the component-level roll-up of file edges (file edges alone never join two comp cards).
  const edges = arch
    ? aggregateEdges(bp).compEdges.filter(e => idset.has(e.from) && idset.has(e.to)).slice(0, 160)
    : bp.edges.filter(e => idset.has(e.from) && idset.has(e.to)).map(e => ({ ...e, count: 1 }));
  const maxC = Math.max(1, ...edges.map(e => e.count || 1));

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui,sans-serif">`;
  s += `<defs><marker id="ah" viewBox="0 0 7 7" markerWidth="14" markerHeight="14" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#7b808a"/></marker></defs>`;
  s += `<rect width="${W}" height="${H}" fill="#1c1d20"/>`;
  s += `<text x="${PAD}" y="26" fill="#e4e6ea" font-size="14" font-weight="bold">CodeBlue \u2014 ${esc((bp.meta && bp.meta.repos || []).join(', ') || 'blueprint')} \u2014 ${esc(view.type)}${view.scope ? ' @ ' + esc(view.scope) : ''}</text>`;
  keys.forEach((k, i) => { s += `<text x="${PAD + i * CW}" y="${TOP - 10}" fill="#9a9fa8" font-size="11" letter-spacing="1">${esc(k.toUpperCase())}</text>`; });
  for (const e of edges) {
    const a = pos[e.from], b = pos[e.to];
    if (!a || !b) continue;
    const forward = b.x >= a.x;
    const x1 = a.x + (forward ? 200 : 0), x2 = b.x + (forward ? 0 : 200), y1 = a.y + 16, y2 = b.y + 16, mx = (x1 + x2) / 2;
    const w = 1 + 2.5 * ((e.count || 1) / maxC);
    s += `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" stroke="#7b808a" stroke-width="${w.toFixed(1)}" fill="none" opacity=".65" marker-end="url(#ah)"><title>${esc(e.from)} \u2192 ${esc(e.to)}${e.count > 1 ? ' (' + e.count + ')' : ''}</title></path>`;
  }
  for (const n of ns) {
    const p = pos[n.id];
    const c = COLORS[n.kind] || '#565f89';
    const label = String(n.label || n.id);
    s += `<g><title>${esc(n.id)}</title><rect x="${p.x}" y="${p.y}" width="200" height="30" rx="6" fill="${c}22" stroke="${c}"/>`;
    s += `<text x="${p.x + 8}" y="${p.y + 19}" fill="#e4e6ea" font-size="10.5">${esc(label.length > 30 ? '\u2026' + label.slice(-29) : label)}</text></g>`;
  }
  s += '</svg>';
  return s;
}

// Sequence diagram. With --to: the shortest path between two nodes. Without: a static call tree from the scope
// (follows call/import/http/reads/writes edges; arrows carry the real edge kind).
const SEQ_KINDS = new Set(['call', 'import', 'http', 'reads', 'writes', 'runs', 'uses', 'cond']);

function callTree(bp, start, depth, maxArrows = 40) {
  const out = new Map();
  for (const e of bp.edges) if (SEQ_KINDS.has(e.kind)) (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e);
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  // a route is served by a file; a symbol lives in a file: begin at the node that has outgoing calls
  const roots = [start];
  for (const e of bp.edges) if ((e.from === start && (e.kind === 'served-by' || e.kind === 'in'))) roots.push(e.to);
  const arrows = [], seen = new Set(roots);
  let frontier = roots.map(id => [id, 0]);
  while (frontier.length && arrows.length < maxArrows) {
    const [id, d] = frontier.shift();
    if (d >= depth) continue;
    for (const e of (out.get(id) || []).slice(0, 8)) {
      const t = byId.get(e.to);
      if (!t || t.kind === 'pkg') continue; // external libraries are not callers in a trace
      arrows.push({ from: id, to: e.to, kind: e.kind, inferred: e.inferred });
      if (!seen.has(e.to)) { seen.add(e.to); frontier.push([e.to, d + 1]); }
      if (arrows.length >= maxArrows) break;
    }
  }
  return { arrows, byId, start };
}

export function renderSequence(bp, view) {
  const from = view.scope, to = view.to;
  let arrows, names = [], order = [];
  const byId = new Map(bp.nodes.map(n => [n.id, n]));
  if (to) {
    const r = trace(bp, from, to, { depth: view.depth || 8, direction: 'callees' });
    const p = r.path || [from];
    arrows = p.slice(0, -1).map((id, i) => {
      const e = bp.edges.find(x => x.from === id && x.to === p[i + 1]);
      return { from: id, to: p[i + 1], kind: e ? e.kind : 'call' };
    });
    order = p;
  } else {
    const t = callTree(bp, from, view.depth || 3);
    arrows = t.arrows;
    order = [from];
    for (const a of arrows) for (const id of [a.from, a.to]) if (!order.includes(id)) order.push(id);
  }
  names = order.map(id => (byId.get(id) || { label: id }).label);
  const idx = new Map(order.map((id, i) => [id, i]));
  const CW = 190, RH = 34, PAD = 40;
  const W = PAD * 2 + Math.max(order.length, 1) * CW, H = PAD * 2 + 40 + Math.max(arrows.length, 4) * RH;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui,sans-serif">`;
  s += `<defs><marker id="ar" viewBox="0 0 8 8" markerWidth="14" markerHeight="14" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#e0af68"/></marker></defs>`;
  s += `<rect width="${W}" height="${H}" fill="#1c1d20"/>`;
  names.forEach((nm, i) => {
    const x = PAD + i * CW, k = (byId.get(order[i]) || {}).kind;
    const c = COLORS[k] || '#7aa2f7';
    s += `<g><title>${esc(order[i])}</title><rect x="${x}" y="20" width="160" height="30" rx="6" fill="${c}22" stroke="${c}"/><text x="${x + 8}" y="40" fill="#e4e6ea" font-size="11">${esc(nm.length > 24 ? nm.slice(0, 23) + '\u2026' : nm)}</text></g>`;
    s += `<line x1="${x + 80}" y1="50" x2="${x + 80}" y2="${H - PAD}" stroke="#4a4e56" stroke-dasharray="4 4"/>`;
  });
  arrows.forEach((a, i) => {
    const y = 84 + i * RH, x1 = PAD + idx.get(a.from) * CW + 80, x2 = PAD + idx.get(a.to) * CW + 80;
    const dash = a.inferred ? ' stroke-dasharray="5 3"' : '';
    s += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="#e0af68" stroke-width="1.5"${dash} marker-end="url(#ar)"/>`;
    s += `<text x="${(x1 + x2) / 2}" y="${y - 6}" fill="#9a9fa8" font-size="10" text-anchor="middle">${esc(a.kind)}</text>`;
  });
  return s + '</svg>';
}
