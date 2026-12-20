// ===== core: data indexes, state, URL hash, helpers (DOM-free: unit-tested in Node) =====
const BP = __DATA__;
const KIND = {
  repo: ['#bb9af7', 'Repository'], comp: ['#7aa2f7', 'Component'], file: ['#7dcfff', 'File'], sym: ['#9ece6a', 'Symbol'], route: ['#e0af68', 'Entry point'],
  table: ['#f7768e', 'Table'], topic: ['#ff9e64', 'Topic / queue'], ext: ['#8a8f99', 'External system'], pkg: ['#2ac3de', 'Package'], session: ['#b4f9f8', 'Work session'],
  commit: ['#9a9fa8', 'Commit'], job: ['#e0af68', 'Scheduled job'], folder: ['#ff9e64', 'Job folder'], sched: ['#bb9af7', 'Scheduler'], ds: ['#f7768e', 'Data source'], fsm: ['#bb9af7', 'State machine'], state: ['#7dcfff', 'State'],
};
const EDGE = { import: '#a3aab6', call: '#6f86b3', http: '#e0af68', reads: '#7dcfff', writes: '#f7768e', cond: '#bb9af7', runs: '#9ece6a', fk: '#ff9e64', uses: '#8a8f99', defines: '#5c616b', touched: '#b4f9f8', contains: '#4e535c', transition: '#c0caf5', triggers: '#ff9e64', references: '#a3aab6', inherits: '#9d7cd8' };
const LAYERS = ['ui', 'api', 'domain', 'integration', 'data', 'shared', 'infra'];
const color = n => (KIND[n.kind] || ['#8a8f99'])[0];

const N = new Map(BP.nodes.map(n => [n.id, n]));
const OUT = new Map(), INN = new Map();
for (const e of BP.edges) {
  (OUT.get(e.from) || OUT.set(e.from, []).get(e.from)).push(e);
  (INN.get(e.to) || INN.set(e.to, []).get(e.to)).push(e);
}
const byId = id => N.get(id);
const outE = id => OUT.get(id) || [];
const inE = id => INN.get(id) || [];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const degree = id => outE(id).length + inE(id).length;
const relPath = n => (n.id.startsWith('file:') ? n.id.split('/').slice(1).join('/') : n.id.replace(/^[a-z]+:/, ''));
const repoOf = n => (n.id.match(/^(?:file|sym|comp|repo):([^/#]+)/) || n.id.match(/^(?:route|table|session|commit):([^:]+):/) || [])[1] || null;
const fileOf = n => (n.kind === 'file' ? n : n.file ? byId(n.file) : null);
const compOf = n => { const f = fileOf(n); return n.kind === 'comp' ? n : f && f.comp ? byId(f.comp) : null; };
const short = (s, k) => { s = String(s == null ? '' : s); return s.length > k ? '\u2026' + s.slice(-(k - 1)) : s; };
const ago = d => { if (!d) return ''; const days = Math.floor((Date.now() - new Date(d)) / 864e5); return days < 1 ? 'today' : days < 30 ? days + 'd ago' : days < 365 ? Math.round(days / 30) + 'mo ago' : Math.round(days / 365) + 'y ago'; };

// ----- views catalogue -----
const VIEWS = [
  ['architecture', 'Architecture', 'Components in layers, with how they connect'], ['module', 'Module', 'Files inside a component and their links'],
  ['workflow', 'Workflow', 'Entry points to handlers to data'], ['sequence', 'Sequence', 'Static call trace from a route or function'],
  ['dataflow', 'Data flow', 'APIs to components to stores and externals'], ['erd', 'ERD', 'Tables, columns, keys and relations'],
  ['class', 'Class', 'Types and their members'], ['tree', 'Tree', 'Directory tree'], ['state', 'State', 'State machines: states and transitions'],
  ['timeline', 'Timeline', 'Git work sessions, AI-assisted highlighted'], ['changes', 'Changes', 'Recent changes and blast radius'],
  ['waterfall', 'Waterfall', 'Call tree bars from an entry'], ['tests', 'Tests', 'Test coverage map'], ['trace', 'Trace', 'Upstream and downstream impact'],
  ['schedule', 'Schedule', 'Control-M folders, jobs and conditions'],
];
function viewList() {
  const hasJobs = BP.nodes.some(n => n.kind === 'job');
  const vs = VIEWS.filter(v => v[0] !== 'schedule' || hasJobs).map(v => ({ type: v[0], label: v[1], desc: v[2] }));
  ((BP.overlay && BP.overlay.diagrams) || []).forEach(d => vs.push({ type: 'custom', id: d.id, label: '\u270e ' + d.title, desc: 'Authored diagram' }));
  return vs;
}

// ----- state -----
const S = { view: 'architecture', scope: null, to: null, id: null, sel: null, overlay: 'none', hideEdge: new Set(), hideLayer: new Set(), hideTests: false, depth: 3, dir: 'both', extra: 0, anim: savedAnim() };
// Saved "Animate links" choice; defaults to off when the OS asks for reduced motion. Safe without a DOM (tests).
function savedAnim() {
  try { const v = localStorage.getItem('cb-anim'); if (v != null) return v === '1'; } catch (e) { /* no storage */ }
  return !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}
const HIST = [];
function hashOf() {
  const p = new URLSearchParams();
  p.set('v', S.view); if (S.scope) p.set('s', S.scope); if (S.to) p.set('to', S.to); if (S.id) p.set('d', S.id);
  if (S.sel) p.set('sel', S.sel); if (S.overlay !== 'none') p.set('o', S.overlay);
  return '#' + p.toString();
}
function readHash(h) {
  const p = new URLSearchParams((h || '').replace(/^#/, ''));
  if (!p.has('v')) return false;
  S.view = p.get('v'); S.scope = p.get('s'); S.to = p.get('to'); S.id = p.get('d'); S.sel = p.get('sel'); S.overlay = p.get('o') || 'none';
  return true;
}

// ----- graph helpers -----
function bfsPath(from, to, maxDepth = 12) {
  if (from === to) return [from];
  const prev = new Map([[from, null]]);
  let fr = [from];
  for (let d = 0; d < maxDepth && fr.length; d++) {
    const nx = [];
    for (const id of fr) for (const e of [...outE(id), ...inE(id)]) {
      const nb = e.from === id ? e.to : e.from;
      if (!prev.has(nb)) { prev.set(nb, id); nx.push(nb); }
    }
    if (prev.has(to)) { const p = [to]; while (prev.get(p[0])) p.unshift(prev.get(p[0])); return p; }
    fr = nx;
  }
  return [];
}
// breadth-first neighbourhood: dir 'down' follows outgoing edges, 'up' incoming, 'both' either.
function reach(id, dir, depth, kinds) {
  const levels = new Map([[id, 0]]);
  let fr = [id];
  for (let d = 1; d <= depth && fr.length; d++) {
    const nx = [];
    for (const x of fr) {
      const es = (dir !== 'up' ? outE(x).map(e => [e, e.to]) : []).concat(dir !== 'down' ? inE(x).map(e => [e, e.from]) : []);
      for (const [e, nb] of es) if ((!kinds || kinds.has(e.kind)) && !levels.has(nb)) { levels.set(nb, d); nx.push(nb); }
    }
    fr = nx;
  }
  return levels;
}
const FLOW_KINDS = new Set(['import', 'call', 'http', 'reads', 'writes', 'runs', 'cond', 'uses', 'fk', 'triggers']);
function naturalView(n) {
  switch (n.kind) {
    case 'repo': return { view: 'architecture', scope: n.id };
    case 'comp': return { view: 'module', scope: n.id };
    case 'file': return { view: 'module', scope: n.comp || null };
    case 'sym': { const f = fileOf(n); return { view: 'module', scope: f && f.comp || null }; }
    case 'route': return { view: 'workflow', scope: n.id };
    case 'table': return { view: 'erd', scope: n.id };
    case 'session': return { view: 'changes', scope: n.id };
    case 'fsm': return { view: 'state', scope: n.id };
    case 'state': return { view: 'state', scope: n.machine };
    case 'job': case 'folder': case 'sched': return { view: 'schedule', scope: n.id };
    default: return { view: 'trace', scope: n.id };
  }
}
// Views worth opening for a node, by kind. Flow views (workflow, sequence, waterfall) are offered only when
// the node has calls to follow, so every suggestion opens something. `sel` keeps the node selected.
function viewsFor(n) {
  const c = compOf(n), out = [], add = (label, view, scope, sel) => out.push({ label, view, scope: scope === undefined ? null : scope, sel: sel || null });
  const hasTypes = id => BP.nodes.some(s => s.kind === 'sym' && (fileOf(s) || {}).comp === id);
  const flow = () => (typeof callTree === 'function' ? callTree(n.id, 3).rows.length > 0 : outE(n.id).some(e => FLOW_KINDS.has(e.kind)));
  switch (n.kind) {
    case 'repo': add('Architecture', 'architecture', n.id); add('Tests', 'tests', n.id); break;
    case 'comp': add('Module', 'module', n.id); if (hasTypes(n.id)) add('Types', 'class', n.id); add('Tests', 'tests', n.id); add('Trace impact', 'trace', n.id); break;
    case 'file': case 'sym':
      add('Module', 'module', c ? c.id : null, n.id);
      if (flow()) { add('Workflow', 'workflow', n.id); add('Sequence', 'sequence', n.id); add('Waterfall', 'waterfall', n.id); }
      if (c) { if (hasTypes(c.id)) add('Types', 'class', c.id); add('Tests', 'tests', c.id); }
      add('Trace impact', 'trace', n.id); break;
    case 'route': add('Workflow', 'workflow', n.id); if (flow() || outE(n.id).length) { add('Sequence', 'sequence', n.id); add('Waterfall', 'waterfall', n.id); } add('Trace impact', 'trace', n.id); break;
    case 'table': add('ERD', 'erd', n.id); add('Trace impact', 'trace', n.id); break;
    case 'session': add('Changes', 'changes', n.id); add('Timeline', 'timeline', null); break;
    case 'job': case 'folder': case 'sched': add('Schedule', 'schedule', n.id); add('Trace impact', 'trace', n.id); break;
    case 'fsm': add('State machine', 'state', n.id); if (n.file && byId(n.file)) { const f = byId(n.file); add('Defining file', 'module', f.comp || null, f.id); } break;
    case 'state': add('State machine', 'state', n.machine); break;
    default: add('Trace impact', 'trace', n.id);
  }
  return out;
}
function parentView(v, scope) {
  const n = scope && byId(scope);
  if (!n) return null;
  if (n.kind === 'comp') return { view: 'architecture', scope: null };
  if (v === 'module' || v === 'tree' || v === 'class') return { view: 'architecture', scope: null };
  if (v === 'workflow' || v === 'trace' || v === 'sequence' || v === 'waterfall') { const c = compOf(n); return c ? { view: 'module', scope: c.id } : { view: 'architecture', scope: null }; }
  return { view: 'architecture', scope: null };
}
