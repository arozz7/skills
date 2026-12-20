// ===== layout: positions for a set of nodes/edges (DOM-free) =====
// Every layout returns { items:[{n,x,y,w,h}], bands:[{label,x,y,w,h}], width, height }.
const CARD = { w: 214, h: 66, gapX: 64, gapY: 14 };
const sizeOf = n => n.kind === 'table' ? { w: 220, h: 38 + 15 * Math.min(12, (n.columns || []).length || 1) } : n.kind === 'comp' || n.kind === 'repo' ? { w: 226, h: 76 } : n.kind === 'session' ? { w: 214, h: 58 } : { w: CARD.w, h: CARD.h };

// Layered (Sugiyama-lite) left-to-right layout: longest-path layers, cycles broken by DFS, barycentre ordering.
function layeredLayout(nodes, edges) {
  const ids = new Set(nodes.map(n => n.id)), out = new Map(), inn = new Map();
  for (const n of nodes) { out.set(n.id, []); inn.set(n.id, []); }
  const state = new Map(), kept = [];
  const adj = new Map(); for (const e of edges) (adj.get(e.from) || adj.set(e.from, []).get(e.from)).push(e);
  const dfs2 = id => { state.set(id, 1); for (const e of adj.get(id) || []) { if (!ids.has(e.to) || e.from === e.to) continue; const s = state.get(e.to); if (s === 1) continue; kept.push(e); if (!s) dfs2(e.to); } state.set(id, 2); };
  const hasIn = new Set(edges.filter(e => ids.has(e.from) && ids.has(e.to)).map(e => e.to));
  for (const n of nodes) if (!hasIn.has(n.id) && !state.get(n.id)) dfs2(n.id);
  for (const n of nodes) if (!state.get(n.id)) dfs2(n.id);
  for (const e of kept) { out.get(e.from).push(e.to); inn.get(e.to).push(e.from); }
  const layer = new Map(); const L = id => { if (layer.has(id)) return layer.get(id); layer.set(id, 0); const v = inn.get(id).length ? 1 + Math.max(...inn.get(id).map(L)) : 0; layer.set(id, v); return v; };
  nodes.forEach(n => L(n.id));
  const cols = []; nodes.forEach(n => (cols[layer.get(n.id)] = cols[layer.get(n.id)] || []).push(n));
  for (let i = 0; i < cols.length; i++) cols[i] = cols[i] || [];
  const order = new Map(); cols.forEach(c => c.forEach((n, i) => order.set(n.id, i)));
  for (let sweep = 0; sweep < 3; sweep++) for (let c = 1; c < cols.length; c++) { // barycentre against the previous layer
    const bc = n => { const p = inn.get(n.id); return p.length ? p.reduce((a, x) => a + order.get(x), 0) / p.length : order.get(n.id); };
    cols[c].sort((a, b) => bc(a) - bc(b)); cols[c].forEach((n, i) => order.set(n.id, i));
  }
  return placeColumns(cols.filter(c => c.length).map(c => ({ label: '', nodes: c })), false);
}

// Vertical lists, one per group; long groups wrap into extra columns. `bands` draws a labelled backdrop.
function placeColumns(groups, bands, maxPerCol = 14) {
  const items = [], bandBoxes = [];
  let x = 24; const top = bands ? 54 : 24;
  let height = 0;
  for (const g of groups) {
    const chunks = []; for (let i = 0; i < g.nodes.length; i += maxPerCol) chunks.push(g.nodes.slice(i, i + maxPerCol));
    const startX = x;
    chunks.forEach((chunk, ci) => {
      let y = top; let w = 0;
      for (const n of chunk) { const s = sizeOf(n); items.push({ n, x, y, w: s.w, h: s.h }); y += s.h + CARD.gapY; w = Math.max(w, s.w); }
      height = Math.max(height, y);
      x += w + (ci < chunks.length - 1 ? 24 : CARD.gapX);
    });
    if (bands) bandBoxes.push({ label: g.label, x: startX - 12, y: 8, w: x - startX - CARD.gapX + 24, h: 0 });
  }
  for (const b of bandBoxes) b.h = height - 8;
  return { items, bands: bandBoxes, width: x, height: height + 24 };
}

// Packed blocks: each group is a compact block (a few columns of cards under a label); blocks flow
// left to right and wrap into rows, so a wide diagram grows downward too. Keeps related cards close.
function packBlocks(groups, opt = {}) {
  const small = !!opt.small, cw = small ? 170 : CARD.w, ch = small ? 40 : CARD.h, gx = 10, gy = small ? 8 : CARD.gapY, ratio = small ? 1.5 : 2, maxCols = opt.maxCols || (small ? 6 : 4);
  const blocks = groups.filter(g => g.nodes.length).map(g => {
    const cols = Math.max(1, Math.min(maxCols, Math.ceil(Math.sqrt(g.nodes.length / ratio)))), rows = Math.ceil(g.nodes.length / cols);
    return { g, cols, rows, w: Math.max(cols * (cw + gx) + 14, Math.min(560, String(g.label).length * 6.6 + 30)), h: 46 + rows * (ch + gy) }; // never narrower than its label
  });
  const area = blocks.reduce((s, b) => s + (b.w + 24) * (b.h + 24), 0), target = Math.max(opt.minWidth || 1100, Math.sqrt(area * 1.7));
  const items = [], bands = []; let x = 12, y = 8, rowH = 0, width = 0;
  for (const b of blocks) {
    if (x > 12 && x + b.w > target) { x = 12; y += rowH + 24; rowH = 0; }
    bands.push({ label: b.g.label, x, y, w: b.w, h: b.h });
    b.g.nodes.forEach((n, i) => { const it = { n, x: x + 12 + (i % b.cols) * (cw + gx), y: y + 44 + Math.floor(i / b.cols) * (ch + gy), w: cw, h: ch }; if (small) it.small = true; items.push(it); });
    x += b.w + 24; rowH = Math.max(rowH, b.h); width = Math.max(width, x);
  }
  return { items, bands, width, height: y + rowH + 24 };
}

// Wrapped grid: groups stacked, each a titled block of small cards.
function gridLayout(groups, cell = { w: 150, h: 46 }, perRow = 8) {
  const items = [], bands = []; let y = 24;
  for (const g of groups) {
    bands.push({ label: g.label, x: 12, y: y - 6, w: perRow * (cell.w + 10) + 20, h: 0, _start: y });
    let i = 0; const top = y + 20;
    for (const n of g.nodes) { items.push({ n, x: 24 + (i % perRow) * (cell.w + 10), y: top + Math.floor(i / perRow) * (cell.h + 8), w: cell.w, h: cell.h, small: true }); i++; }
    y = top + Math.ceil(g.nodes.length / perRow) * (cell.h + 8) + 14;
    const b = bands[bands.length - 1]; b.h = y - b.y - 6;
  }
  return { items, bands, width: perRow * (cell.w + 10) + 48, height: y + 20 };
}

// Trace: focus in the middle, upstream layers to the left, downstream to the right.
function traceLayout(focus, up, down) {
  const colsL = [], colsR = [];
  for (const [id, d] of up) if (d > 0) (colsL[d - 1] = colsL[d - 1] || []).push(byId(id));
  for (const [id, d] of down) if (d > 0) (colsR[d - 1] = colsR[d - 1] || []).push(byId(id));
  const groups = [...colsL.slice().reverse().map((c, i) => ({ label: 'USED BY \u00b7 hop ' + (colsL.length - i), nodes: (c || []).filter(Boolean) })), { label: 'FOCUS', nodes: [focus] },
    ...colsR.map((c, i) => ({ label: 'DEPENDS ON \u00b7 hop ' + (i + 1), nodes: (c || []).filter(Boolean) }))].filter(g => g.nodes.length);
  return placeColumns(groups, true);
}

function fitTransform(width, height, vw, vh, pad = 40) {
  const k = Math.min((vw - pad * 2) / Math.max(width, 1), (vh - pad * 2) / Math.max(height, 1), 1.4);
  return { k: Math.max(k, 0.02), x: (vw - width * k) / 2, y: Math.max(pad / 2, (vh - height * k) / 2) };
}
