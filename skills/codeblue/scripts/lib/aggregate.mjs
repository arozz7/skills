// Roll file-level edges up to component and repository level so architecture views can draw connectors.
const FLOW = new Set(['import', 'call', 'http', 'reads', 'writes', 'uses', 'references', 'runs', 'cond', 'fk', 'link']);

const repoOf = id => (id.match(/^(?:file|sym|comp):([^/#]+)/) || id.match(/^(?:route|table|session):([^:]+):/) || [])[1] || null;

export function aggregateEdges(bp) {
  const compOf = new Map();
  for (const n of bp.nodes) if (n.kind === 'file' && n.comp) compOf.set(n.id, n.comp);
  for (const n of bp.nodes) if (n.kind === 'sym' && n.file && compOf.has(n.file)) compOf.set(n.id, compOf.get(n.file));
  const lift = id => compOf.get(id) || id;
  const comps = new Map();
  const repos = new Map();
  const bump = (m, from, to, kind) => {
    const k = `${from}\u0000${to}`;
    const cur = m.get(k) || { from, to, count: 0, kinds: {} };
    cur.count++; cur.kinds[kind] = (cur.kinds[kind] || 0) + 1;
    m.set(k, cur);
  };
  const compIds = new Set(bp.nodes.filter(n => n.kind === 'comp').map(n => n.id));
  const other = new Set(bp.nodes.filter(n => ['table', 'ext', 'topic', 'ds', 'route'].includes(n.kind)).map(n => n.id));
  for (const e of bp.edges) {
    if (!FLOW.has(e.kind)) continue;
    const a = lift(e.from), b = lift(e.to);
    if (a !== b && compIds.has(a) && (compIds.has(b) || other.has(b))) bump(comps, a, b, e.kind);
    const ra = repoOf(e.from), rb = repoOf(e.to);
    if (ra && rb && ra !== rb) bump(repos, `repo:${ra}`, `repo:${rb}`, e.kind);
  }
  const out = m => [...m.values()].sort((x, y) => y.count - x.count);
  return { compEdges: out(comps), repoEdges: out(repos) };
}
