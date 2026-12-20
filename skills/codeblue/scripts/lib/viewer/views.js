// ===== views: which nodes/edges each diagram type shows, and how they are laid out (DOM-free) =====
const MAX_NODES = 260;
const isTest = n => n.facts && n.facts.testStatus === 'test';
const edgesAmong = (set, kinds) => BP.edges.filter(e => set.has(e.from) && set.has(e.to) && (!kinds || kinds.has(e.kind)));
// Busiest nodes first. Big views start small so labels stay readable; the status bar offers "show more" (S.extra).
let CUT = 0;
function capNodes(nodes, k = MAX_NODES) {
  k = Math.min(k, 60) + S.extra;
  if (nodes.length <= k) return { nodes, cut: 0 };
  CUT = Math.max(CUT, nodes.length - k);
  const keep = nodes.slice().sort((a, b) => degree(b.id) - degree(a.id)).slice(0, k);
  return { nodes: keep, cut: nodes.length - k };
}
function defaultComp() {
  const comps = BP.nodes.filter(n => n.kind === 'comp');
  return comps.sort((a, b) => BP.nodes.filter(f => f.comp === b.id).length - BP.nodes.filter(f => f.comp === a.id).length)[0] || null;
}
function sessionsRecent(k = 5) { return BP.nodes.filter(n => n.kind === 'session').sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, k); }

function callTree(startId, depth, maxRows = 60) {
  const kinds = new Set(['call', 'import', 'http', 'reads', 'writes', 'runs', 'uses']);
  const roots = [startId]; outE(startId).forEach(e => { if (e.kind === 'served-by' || e.kind === 'in') roots.push(e.to); });
  const rows = [], arrows = [], seen = new Set(roots);
  const walk = (id, d) => {
    if (d >= depth || rows.length >= maxRows) return;
    for (const e of outE(id).filter(x => kinds.has(x.kind)).slice(0, 8)) {
      const t = byId(e.to); if (!t || t.kind === 'pkg') continue;
      arrows.push({ from: id, to: e.to, kind: e.kind, inferred: e.inferred });
      if (!seen.has(e.to)) { seen.add(e.to); rows.push({ n: t, depth: d + 1 }); walk(e.to, d + 1); }
    }
  };
  roots.forEach(r => { if (r !== startId) arrows.push({ from: startId, to: r, kind: 'served-by' }); });
  roots.forEach(r => walk(r, 0));
  return { rows, arrows, roots };
}

// Number of things a model shows (cards, sequence participants or waterfall rows).
const modelSize = m => !m ? 0 : m.layout && m.layout.items.length ? m.layout.items.length : m.order ? m.order.length : m.rows ? m.rows.length : 0;

// Default entry for sequence / waterfall: the route whose static call tree is biggest.
function bestRoute() {
  let best = null, bestN = -1;
  for (const r of BP.nodes.filter(n => n.kind === 'route').slice(0, 60)) { const n = callTree(r.id, 3).arrows.length; if (n > bestN) { best = r; bestN = n; } }
  return best;
}

// Returns { kind, layout, edges, title, note, empty, extra }
function viewModel() {
  const v = S.view; let scope = S.scope && byId(S.scope);
  let m;
  if (v === 'architecture') m = archModel(scope);
  else if (v === 'module') m = moduleModel(scope);
  else if (v === 'class') m = classModel(scope);
  else if (v === 'erd') m = erdModel(scope);
  else if (v === 'tree') m = treeModel(scope);
  else if (v === 'workflow') m = workflowModel(scope);
  else if (v === 'sequence') m = sequenceModel(scope);
  else if (v === 'dataflow') m = dataflowModel();
  else if (v === 'state') m = stateModel(scope);
  else if (v === 'timeline') m = timelineModel(scope);
  else if (v === 'changes') m = changesModel(scope);
  else if (v === 'waterfall') m = waterfallModel(scope);
  else if (v === 'tests') m = testsModel(scope);
  else if (v === 'trace') m = traceModel(scope);
  else if (v === 'schedule') m = scheduleModel(scope);
  else if (v === 'custom') m = customModel();
  else m = { empty: 'Unknown view ' + v };
  return filterModel(m);
}

function filterModel(m) {
  if (!m.layout) return m;
  const hidden = n => (S.hideTests && isTest(n)) || (n.layer && S.hideLayer.has(n.layer));
  const drop = new Set(m.layout.items.filter(i => hidden(i.n)).map(i => i.n.id));
  if (drop.size) { m.layout.items = m.layout.items.filter(i => !drop.has(i.n.id)); m.edges = (m.edges || []).filter(e => !drop.has(e.from) && !drop.has(e.to)); }
  m.edges = (m.edges || []).filter(e => !S.hideEdge.has(e.kind));
  return m;
}

function archModel(scope) {
  const repos = BP.nodes.filter(n => n.kind === 'repo');
  if (repos.length > 1 && !scope) {
    const ext = BP.nodes.filter(n => n.kind === 'ext' || n.kind === 'ds').slice(0, 14);
    const layout = placeColumns([{ label: 'REPOSITORIES', nodes: repos }, { label: 'EXTERNAL & DATA SOURCES', nodes: ext }], true);
    const set = new Set([...repos, ...ext].map(n => n.id));
    const edges = (BP.repoEdges || []).map(e => ({ ...e, kind: Object.keys(e.kinds)[0] || 'call' })).concat(edgesAmong(set, new Set(['http', 'uses'])));
    return { kind: 'cards', layout, edges, title: 'System of ' + repos.length + ' repositories', note: 'Double-click a repository to open its components.' };
  }
  const rid = scope && scope.kind === 'repo' ? scope.label : null;
  let comps = BP.nodes.filter(n => n.kind === 'comp' && (!rid || n.repo === rid));
  const c = capNodes(comps, 90); comps = c.nodes;
  const other = BP.nodes.filter(n => ['table', 'topic', 'ds'].includes(n.kind) && (!rid || repoOf(n) === rid || n.kind === 'ds')).sort((a, b) => degree(b.id) - degree(a.id)).slice(0, 14);
  const ext = BP.nodes.filter(n => n.kind === 'ext').sort((a, b) => degree(b.id) - degree(a.id)).slice(0, 12);
  const groups = [];
  for (const L of LAYERS.concat(['other'])) { const g = comps.filter(x => (x.layer || 'other') === L || (L === 'other' && !LAYERS.includes(x.layer))); if (g.length) groups.push({ label: L.toUpperCase(), nodes: g.sort((a, b) => degree(b.id) - degree(a.id)) }); }
  if (other.length) groups.push({ label: 'DATA & MESSAGING', nodes: other });
  if (ext.length) groups.push({ label: 'EXTERNAL', nodes: ext });
  const set = new Set(groups.flatMap(g => g.nodes.map(n => n.id)));
  const edges = (BP.compEdges || []).filter(e => set.has(e.from) && set.has(e.to)).map(e => ({ ...e, kind: Object.keys(e.kinds).sort((a, b) => e.kinds[b] - e.kinds[a])[0] }));
  return { kind: 'cards', layout: placeColumns(groups, true, 13), edges, title: rid ? 'Components of ' + rid : 'Architecture', note: c.cut ? 'Showing the ' + comps.length + ' busiest of ' + (comps.length + c.cut) + ' components.' : '' };
}

function moduleModel(scope) {
  let comp = scope && (scope.kind === 'comp' ? scope : compOf(scope));
  if (scope && scope.kind === 'repo') comp = null;
  if (!comp && !(scope && scope.kind === 'repo')) comp = defaultComp();
  const files = BP.nodes.filter(n => n.kind === 'file' && (comp ? n.comp === comp.id : repoOf(n) === (scope && scope.label)));
  const c = capNodes(files, 120);
  const set = new Set(c.nodes.map(n => n.id));
  const routes = BP.nodes.filter(n => n.kind === 'route' && set.has(n.file));
  routes.forEach(r => set.add(r.id));
  const ghosts = new Map();
  for (const f of c.nodes) for (const e of [...outE(f.id), ...inE(f.id)]) {
    if (!FLOW_KINDS.has(e.kind)) continue; const other = e.from === f.id ? e.to : e.from; const o = byId(other);
    if (o && !set.has(other) && ['file', 'table', 'ext', 'ds'].includes(o.kind) && ghosts.size < 14) ghosts.set(other, { ...o, ghost: true });
  }
  [...ghosts.values()].forEach(g => set.add(g.id));
  const fileNodes = c.nodes.filter(n => !n.ghost), routeNodes = routes;
  const nodes = [...routeNodes, ...fileNodes, ...[...ghosts.values()].map(g => byId(g.id))];
  const edges = edgesAmong(set, FLOW_KINDS).concat(routes.map(r => ({ from: r.id, to: r.file, kind: 'served-by' })));
  const layout = layeredLayout(nodes, edges.map(e => e.kind === 'served-by' ? e : e));
  layout.items.forEach(i => { if (ghosts.has(i.n.id)) i.ghost = true; });
  return { kind: 'cards', layout, edges, title: comp ? 'Module ' + comp.label : 'Repository files', note: (c.cut ? 'Showing the ' + c.nodes.length + ' busiest of ' + (c.nodes.length + c.cut) + ' files. ' : '') + (ghosts.size ? 'Dimmed cards are outside this module.' : ''), scopeId: comp && comp.id };
}

function classModel(scope) {
  const comp = scope && (scope.kind === 'comp' ? scope : compOf(scope)) || defaultComp();
  const syms = BP.nodes.filter(n => n.kind === 'sym' && (!comp || (fileOf(n) || {}).comp === comp.id));
  const c = capNodes(syms, 160); const set = new Set(c.nodes.map(n => n.id));
  const by = {}; c.nodes.forEach(n => (by[(fileOf(n) || {}).label || '?'] = by[(fileOf(n) || {}).label || '?'] || []).push(n));
  const groups = Object.keys(by).sort().map(k => ({ label: k, nodes: by[k] }));
  return { kind: 'cards', layout: packBlocks(groups), edges: edgesAmong(set, new Set(['call', 'inherits', 'references', 'uses'])), title: 'Types in ' + (comp ? comp.label : 'repository'), empty: !syms.length && 'No symbols (the scan may have run in lite mode: use --full).' };
}

function erdModel(scope) {
  let tables = BP.nodes.filter(n => n.kind === 'table');
  if (scope && scope.kind === 'table') { const ids = new Set([scope.id]); [...outE(scope.id), ...inE(scope.id)].filter(e => e.kind === 'fk').forEach(e => { ids.add(e.from); ids.add(e.to); }); tables = tables.filter(t => ids.has(t.id)); }
  else if (scope && scope.kind === 'repo') tables = tables.filter(t => repoOf(t) === scope.label);
  const c = capNodes(tables, 60); const set = new Set(c.nodes.map(n => n.id));
  const by = {}; c.nodes.forEach(t => (by[t.schema || repoOf(t) || 'tables'] = by[t.schema || repoOf(t) || 'tables'] || []).push(t));
  const groups = Object.keys(by).sort().map(k => ({ label: k, nodes: by[k].sort((a, b) => String(a.label).localeCompare(b.label)) }));
  return { kind: 'erd', layout: placeColumns(groups, true, 6), edges: edgesAmong(set, new Set(['fk'])), title: 'Entity relationships', empty: !tables.length && 'No tables found. SQL / Prisma / JPA / Oracle DDL files create them.', note: c.cut ? 'Showing 60 of ' + tables.length + ' tables; scope to a table or repository.' : '' };
}

// Directory tree: every directory of the scope as a labelled block, files listed by name.
// Structure matters more than importance here, so the cap is generous (400 files) and "show more" lifts it.
function treeModel(scope) {
  const comp = scope && scope.kind === 'comp' ? scope : null;
  const files = BP.nodes.filter(n => n.kind === 'file' && (!comp || n.comp === comp.id) && (!scope || scope.kind !== 'repo' || repoOf(n) === scope.label));
  const cap = 400 + S.extra * 3, cut = Math.max(0, files.length - cap);
  const shown = cut ? files.slice().sort((a, b) => degree(b.id) - degree(a.id)).slice(0, cap) : files;
  if (cut) CUT = Math.max(CUT, cut);
  const by = {};
  shown.forEach(f => { const d = f.id.split('/').slice(1, -1).join('/') || '.'; (by[d] = by[d] || []).push(f); });
  const tested = fs => { const src = fs.filter(f => f.facts && ['direct', 'indirect', 'untested'].includes(f.facts.testStatus)); return src.length ? Math.round(100 * src.filter(f => f.facts.testStatus !== 'untested').length / src.length) : null; };
  const groups = Object.keys(by).sort().map(k => { const pct = tested(by[k]); return { label: (k === '.' ? '(root)' : k) + ' \u00b7 ' + by[k].length + (by[k].length === 1 ? ' file' : ' files') + (pct == null ? '' : ' \u00b7 ' + pct + '% tested'), nodes: by[k].sort((a, b) => String(a.label).localeCompare(b.label)) }; });
  return { kind: 'cards', layout: packBlocks(groups, { small: true }), edges: [], title: 'Directory tree' + (comp ? ': ' + comp.label : ''), note: (cut ? 'Showing the ' + shown.length + ' most connected of ' + files.length + ' files. ' : files.length + ' files in ' + groups.length + ' directories. ') + 'Cards are coloured by test status; double-click to open a file in its module.' };
}

function workflowModel(scope) {
  let seeds, edges = [];
  if (scope) seeds = [scope];
  else seeds = BP.nodes.filter(n => n.kind === 'route').slice(0, 24);
  if (!seeds.length) return { empty: 'No entry points (routes) found. Scope to a file, or author a workflow in overlay.json.' };
  const kinds = new Set([...FLOW_KINDS, 'served-by', 'in']);
  const levels = new Map();
  for (const s of seeds) for (const [id, d] of reach(s.id, 'down', scope ? S.depth + 1 : 2, kinds)) if (!levels.has(id) || levels.get(id) > d) levels.set(id, d);
  let nodes = [...levels.keys()].map(byId).filter(n => n && n.kind !== 'pkg' && n.kind !== 'comp' && n.kind !== 'repo');
  const c = capNodes(nodes, 120); nodes = c.nodes; const set = new Set(nodes.map(n => n.id));
  edges = edgesAmong(set, kinds);
  return { kind: 'cards', layout: layeredLayout(nodes, edges), edges, title: scope ? 'Workflow from ' + scope.label : 'Entry points and what they reach', note: c.cut ? 'Showing the busiest ' + nodes.length + ' of ' + (nodes.length + c.cut) + '.' : '' };
}

function sequenceModel(scope) {
  if (!scope) { const r = bestRoute(); if (!r) return { empty: 'Pick a route or function to trace (right-click a card, then Sequence).' }; scope = r; }
  let order, arrows;
  if (S.to) { const p = bfsPath(scope.id, S.to, 10); order = p; arrows = p.slice(0, -1).map((id, i) => { const e = outE(id).find(x => x.to === p[i + 1]) || inE(id).find(x => x.from === p[i + 1]); return { from: id, to: p[i + 1], kind: e ? e.kind : 'call' }; }); }
  else { const t = callTree(scope.id, S.depth); arrows = t.arrows.slice(0, 40); order = [scope.id]; arrows.forEach(a => [a.from, a.to].forEach(x => { if (!order.includes(x)) order.push(x); })); }
  if (order.length < 2) return { empty: scope.label + ' makes no calls the static scan can see. Author the flow in overlay.json (async, DI, config-driven).' };
  return { kind: 'sequence', order: order.map(byId).filter(Boolean), arrows, title: 'Call trace from ' + scope.label, edges: [], layout: { items: [], bands: [], width: order.length * 200 + 60, height: arrows.length * 38 + 140 } };
}

function dataflowModel() {
  const routes = BP.nodes.filter(n => n.kind === 'route').slice(0, 30);
  const comps = BP.nodes.filter(n => n.kind === 'comp').sort((a, b) => degree(b.id) - degree(a.id)).slice(0, 40);
  const stores = BP.nodes.filter(n => ['table', 'ds'].includes(n.kind)).sort((a, b) => degree(b.id) - degree(a.id)).slice(0, 20);
  const topics = BP.nodes.filter(n => n.kind === 'topic').slice(0, 12), ext = BP.nodes.filter(n => n.kind === 'ext').slice(0, 14);
  const groups = [['APIs', routes], ['COMPONENTS', comps], ['STORES', stores], ['TOPICS', topics], ['EXTERNAL', ext]].filter(g => g[1].length).map(g => ({ label: g[0], nodes: g[1] }));
  const set = new Set(groups.flatMap(g => g.nodes.map(n => n.id)));
  const edges = (BP.compEdges || []).filter(e => set.has(e.from) && set.has(e.to)).map(e => ({ ...e, kind: Object.keys(e.kinds)[0] }));
  routes.forEach(r => { const c = compOf(byId(r.file) || r); if (c && set.has(c.id)) edges.push({ from: r.id, to: c.id, kind: 'served-by' }); });
  return { kind: 'cards', layout: placeColumns(groups, true, 14), edges, title: 'Data flow' };
}

// State machine: states as cards (initial and terminal marked), one labelled arrow per transition.
function stateModel(scope) {
  const ms = BP.nodes.filter(n => n.kind === 'fsm');
  if (!ms.length) return { empty: 'No state machines found. CodeBlue detects enums named *State / *Status / *Phase / *Stage with transitions in the code (Rust, TypeScript, Python, Java, Kotlin, C#). Author one in overlay.json (stateMachines) for flows it cannot see.' };
  const m = scope && scope.kind === 'fsm' ? scope : scope && scope.kind === 'state' && byId(scope.machine) || ms[0];
  const states = outE(m.id).filter(e => e.kind === 'defines').map(e => byId(e.to)).filter(Boolean);
  const set = new Set(states.map(s => s.id));
  const edges = edgesAmong(set, new Set(['transition']));
  const authored = /authored/.test(m.summary || '');
  const others = ms.length > 1 ? ' ' + (ms.length - 1) + ' other machine' + (ms.length > 2 ? 's' : '') + ': pick one under STATE MACHINES in the left list.' : '';
  const how = authored ? ' Authored in overlay.json.' : ' Inferred from code (assignments, match/case arms, transition tables); dynamic or config-driven changes are not visible.';
  return { kind: 'cards', layout: layeredLayout(states, edges), edges, title: 'State machine: ' + m.label, note: (edges.length ? '' : 'No transitions were found between these states. ') + 'Initial states are marked \u25B6, terminal states \u25A0.' + how + others, scopeId: m.id };
}

function timelineModel(scope) {
  let ss = BP.nodes.filter(n => n.kind === 'session' && (!scope || scope.kind !== 'repo' || n.repo === scope.label));
  if (!ss.length) return { empty: 'No git sessions in the scan window.' + (BP.meta.shallow ? ' This is a shallow clone: re-scan with --deepen.' : ' Re-scan with a longer --since.') };
  ss = ss.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const by = {}; ss.forEach(s => (by[(s.date || '?').slice(0, 7)] = by[(s.date || '?').slice(0, 7)] || []).push(s));
  const ai = ss.filter(s => s.ai).length;
  return { kind: 'cards', layout: gridLayout(Object.keys(by).sort().map(k => ({ label: k + ' \u00b7 ' + by[k].length + ' sessions', nodes: by[k] })), { w: 200, h: 54 }, 5), edges: [], title: 'Work sessions', note: ai + ' of ' + ss.length + ' sessions AI-assisted (purple).' };
}

// "AI-assisted" = a session whose commits carry an AI trailer; a file is AI-heavy when half or more of its commits do.
function aiSummary(sessions, files) {
  const as = sessions.filter(s => s.ai).length, heavy = files.filter(f => (f.facts || {}).aiShare >= 50 && (f.facts || {}).commits).length;
  return 'AI-assisted: ' + as + ' of ' + sessions.length + ' session' + (sessions.length === 1 ? '' : 's') + ', ' + heavy + ' of ' + files.length + ' changed files are mostly AI (\u{1F916} with purple ring; % = share of the file\u2019s commits). Detected from commit trailers, so unmarked AI work counts as human.';
}
function changesModel(scope) {
  const sessions = scope && scope.kind === 'session' ? [scope] : sessionsRecent(5);
  if (!sessions.length) return { empty: 'No sessions to show changes for.' };
  const files = new Map();
  sessions.forEach(s => outE(s.id).filter(e => e.kind === 'touched').forEach(e => files.set(e.to, byId(e.to))));
  const impacted = new Map();
  for (const f of files.keys()) for (const e of inE(f)) if (FLOW_KINDS.has(e.kind) && byId(e.from) && byId(e.from).kind === 'file' && !files.has(e.from)) impacted.set(e.from, byId(e.from));
  const groups = [{ label: 'SESSIONS', nodes: sessions }, { label: 'CHANGED FILES', nodes: [...files.values()].filter(Boolean) }, { label: 'IMPACTED DEPENDENTS (blast radius)', nodes: [...impacted.values()].slice(0, 40) }].filter(g => g.nodes.length);
  const set = new Set(groups.flatMap(g => g.nodes.map(n => n.id)));
  return { kind: 'cards', layout: placeColumns(groups, true), edges: edgesAmong(set, new Set([...FLOW_KINDS, 'touched'])), title: sessions.length === 1 ? 'Changes in ' + sessions[0].label : 'Changes in the last ' + sessions.length + ' sessions', note: aiSummary(sessions, [...files.values()].filter(Boolean)) };
}

function waterfallModel(scope) {
  if (!scope) scope = bestRoute(); if (!scope) return { empty: 'Pick an entry point to see its call tree.' };
  const t = callTree(scope.id, S.depth + 1, 40);
  if (!t.rows.length) return { empty: scope.label + ' has no outgoing calls in the scan.' };
  const rows = [{ n: scope, depth: 0 }, ...t.rows];
  return { kind: 'waterfall', rows, title: 'Call tree from ' + scope.label, edges: [], layout: { items: [], bands: [], width: 900, height: rows.length * 34 + 80 } };
}

function testsModel(scope) {
  let files = BP.nodes.filter(n => n.kind === 'file' && n.facts && n.facts.testStatus !== 'test');
  if (scope && scope.kind === 'comp') files = files.filter(f => f.comp === scope.id); else if (scope && scope.kind === 'repo') files = files.filter(f => repoOf(f) === scope.label);
  const cnt = { direct: 0, indirect: 0, untested: 0 }; files.forEach(f => cnt[f.facts.testStatus]++);
  const measured = BP.meta.coverage ? ' Measured coverage from ' + BP.meta.coverage.reports + ' report(s).' : ' Estimated from naming and call edges; no coverage report found.';
  const note = cnt.direct + ' tested \u00b7 ' + cnt.indirect + ' indirect \u00b7 ' + cnt.untested + ' untested.' + measured;
  if (!files.length) return { empty: 'No source files to assess in this scope.' };
  const rows = files.map(f => ({ n: f, status: f.facts.testStatus, lines: f.facts.lines || 0, used: f.facts.fanIn || 0, cov: f.facts.coverage ? f.facts.coverage.pct : null, comp: (byId(f.comp) || {}).label || '.', hot: f.facts.hotspot || 0 }));
  return { kind: 'table', rows, cnt, title: 'Test coverage', note, edges: [], tableCols: [['status', 'Status'], ['n', 'File'], ['comp', 'Component'], ['lines', 'Lines'], ['used', 'Used by'], ['cov', 'Coverage'], ['hot', 'Hotspot']] };
}

// Hop distance from `id` over an explicit edge list (components and repositories keep their own lists).
function reachOver(list, id, dir, depth) {
  const levels = new Map([[id, 0]]); let fr = [id];
  for (let d = 1; d <= depth && fr.length; d++) {
    const nx = [];
    for (const x of fr) for (const e of list) {
      const nb = dir !== 'up' && e.from === x ? e.to : dir !== 'down' && e.to === x ? e.from : null;
      if (nb && !levels.has(nb)) { levels.set(nb, d); nx.push(nb); }
    }
    fr = nx;
  }
  return levels;
}

// Impact works for every node kind: files and symbols follow call/import links, components and repositories
// follow their rolled-up links, a route is traced through the file that handles it, a session shows its changes.
function traceModel(scope) {
  if (!scope) scope = BP.nodes.filter(n => n.kind === 'file').sort((a, b) => degree(b.id) - degree(a.id))[0]; if (!scope) return { empty: 'Nothing to trace.' };
  if (scope.kind === 'session') return changesModel(scope);
  let focus = scope, lead = '';
  if (scope.kind === 'route') { const e = outE(scope.id).find(x => x.kind === 'served-by' || x.kind === 'in'); const f = e && byId(e.to); if (f) { focus = f; lead = scope.label + ' is handled in ' + f.label + '. '; } }
  const rolled = focus.kind === 'comp' ? (BP.compEdges || []) : focus.kind === 'repo' ? (BP.repoEdges || []) : null;
  const skip = d => S.dir === (d === 'up' ? 'down' : 'up');
  const walk = d => skip(d) ? new Map() : rolled ? reachOver(rolled, focus.id, d, S.depth) : reach(focus.id, d, S.depth, FLOW_KINDS);
  const up = walk('up'), down = walk('down');
  const layout = traceLayout(focus, up, down);
  const set = new Set(layout.items.map(i => i.n.id));
  const edges = rolled ? rolled.filter(e => set.has(e.from) && set.has(e.to)).map(e => ({ ...e, kind: Object.keys(e.kinds || {}).sort((a, b) => e.kinds[b] - e.kinds[a])[0] || 'call' })) : edgesAmong(set, FLOW_KINDS);
  const alone = layout.items.length <= 1;
  return { kind: 'cards', layout, edges, title: 'Impact of ' + focus.label, note: lead + (alone ? 'No links to or from ' + focus.label + ' were found by the static scan (dynamic calls, DI and config-driven wiring are not visible).' : 'Left: what uses it (breaks if it changes). Right: what it depends on.'), focus: focus.id };
}

function scheduleModel(scope) {
  let jobs = BP.nodes.filter(n => n.kind === 'job');
  if (scope && scope.kind === 'folder') jobs = jobs.filter(j => j.folder === scope.label);
  else if (scope && scope.kind === 'job') { const near = reach(scope.id, 'both', 2, new Set(['cond', 'contains'])); jobs = jobs.filter(j => near.has(j.id)); }
  if (!jobs.length) return { empty: 'No Control-M jobs. Re-scan with --controlm <folder with the exports>.' };
  const c = capNodes(jobs, 140); const set = new Set(c.nodes.map(n => n.id));
  const folders = BP.nodes.filter(n => n.kind === 'folder' && c.nodes.some(j => j.folder === n.label));
  folders.forEach(f => set.add(f.id)); const sched = byId('sched:controlm'); if (sched && !scope) set.add(sched.id);
  const targets = new Map(); c.nodes.forEach(j => outE(j.id).forEach(e => { if (['runs', 'reads', 'writes', 'call'].includes(e.kind) && targets.size < 40) targets.set(e.to, byId(e.to)); }));
  [...targets.keys()].forEach(id => set.add(id));
  const nodes = [...set].map(byId).filter(Boolean);
  const edges = edgesAmong(set, new Set(['contains', 'cond', 'runs', 'reads', 'writes', 'call']));
  return { kind: 'cards', layout: layeredLayout(nodes, edges), edges, title: 'Schedule', note: c.cut ? 'Showing 140 of ' + jobs.length + ' jobs.' : '' };
}

function customModel() {
  const d = ((BP.overlay && BP.overlay.diagrams) || []).find(x => x.id === S.id);
  if (!d) return { empty: 'Authored diagram not found.' };
  const ids = [...new Set((d.steps || []).flatMap(s => [s.node, s.to].filter(Boolean)))];
  const nodes = ids.map(byId).filter(Boolean); const set = new Set(ids);
  const edges = (d.steps || []).filter(s => s.to).map(s => ({ from: s.node, to: s.to, kind: 'step', label: s.text }));
  return { kind: 'cards', layout: layeredLayout(nodes, edges.concat(edgesAmong(set, FLOW_KINDS))), edges, title: d.title };
}
